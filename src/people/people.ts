import type { Capsules } from '../capsules.ts';
import { Debounced } from '../debounced.ts';
import type { Sql } from '../db/db.ts';
import { GatewayError, NotFoundError } from '../errors.ts';
import type { PersonRefs } from '../generation/engine.ts';
import type { Llm } from '../generation/llm.ts';
import { contactRef, orderedPair, parseContactRef } from '../refs.ts';
import { proposeGroups, resolveGroups, type ContactInfo } from './grouping.ts';

export interface PersonContact {
  ref: string;
  kind: 'contact' | 'author';
  name: string;
  platformId: string;
  profileUrl: string | null;
}

export interface Person {
  id: number;
  displayName: string;
  note: string;
  closeFriend: boolean;
  neverMiss: boolean;
  contacts: PersonContact[];
}

const GROUPING_BUDGET_TOKENS = 30_000;

// People group the user's contacts across platforms. The LLM proposes the grouping after capsules
// change; the user's merges and splits always win (see GLOSSARY.md).
export class People {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly debounced: Debounced;

  constructor(deps: { sql: Sql; llm: Llm; capsules: Capsules; debounceMs: number }) {
    this.sql = deps.sql;
    this.llm = deps.llm;
    this.capsules = deps.capsules;
    this.debounced = new Debounced((accountId) => this.regroup(accountId), deps.debounceMs, 'people');
  }

  schedule(accountId: number) {
    this.debounced.schedule(accountId);
  }


  async idle() {
    await this.debounced.idle();
  }


  async list(accountId: number): Promise<Person[]> {
    const people = await this.sql`select id, display_name, note, close_friend, never_miss from people where account_id = ${accountId} order by display_name, id`;
    const contacts = await this.sql`
      select person_id, contact_ref, kind, name, platform_id, profile_url from person_contacts where account_id = ${accountId} order by contact_ref`;
    return people.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      note: p.note,
      closeFriend: p.closeFriend,
      neverMiss: p.neverMiss,
      contacts: contacts
        .filter((c) => c.personId === p.id)
        .map((c) => ({ ref: c.contactRef, kind: c.kind, name: c.name, platformId: c.platformId, profileUrl: c.profileUrl })),
    }));
  }

  async get(accountId: number, personId: number): Promise<Person> {
    const person = (await this.list(accountId)).find((p) => p.id === personId);
    if (!person) throw new NotFoundError(`Unknown person: ${personId}`);
    return person;
  }

  async update(accountId: number, personId: number, input: { note?: string; closeFriend?: boolean; neverMiss?: boolean }) {
    const p = await this.get(accountId, personId);
    await this.sql`
      update people set note = ${input.note?.trim() ?? p.note}, close_friend = ${input.closeFriend ?? p.closeFriend},
        never_miss = ${input.neverMiss ?? p.neverMiss}
      where id = ${personId}`;
  }

  async merge(accountId: number, personId: number, otherId: number) {
    if (personId === otherId) return;
    const [person, other] = [await this.get(accountId, personId), await this.get(accountId, otherId)];
    await this.sql.begin(async (tx) => {
      // A pair for every two contacts, so splitting one of them off later leaves the rest merged.
      for (const x of person.contacts) {
        for (const y of other.contacts) {
          const [a, b] = orderedPair(x.ref, y.ref);
          await tx`insert into person_merges (account_id, contact_a, contact_b) values (${accountId}, ${a}, ${b}) on conflict do nothing`;
          await tx`delete from person_splits where account_id = ${accountId} and contact_a = ${a} and contact_b = ${b}`;
        }
      }
      await tx`update person_contacts set person_id = ${personId} where person_id = ${otherId}`;
      await tx`update people set never_miss = never_miss or ${other.neverMiss}, close_friend = close_friend or ${other.closeFriend} where id = ${personId}`;
      await tx`delete from people where id = ${otherId}`;
    });
  }

  async split(accountId: number, personId: number, contactRef: string) {
    const person = await this.get(accountId, personId);
    const contact = person.contacts.find((c) => c.ref === contactRef);
    if (!contact) throw new GatewayError(`${contactRef} isn't one of this person's contacts`);
    if (person.contacts.length === 1) return;
    await this.sql.begin(async (tx) => {
      for (const other of person.contacts.filter((c) => c.ref !== contactRef)) {
        const [a, b] = orderedPair(contactRef, other.ref);
        await tx`insert into person_splits (account_id, contact_a, contact_b) values (${accountId}, ${a}, ${b}) on conflict do nothing`;
      }
      await tx`delete from person_merges where account_id = ${accountId} and (contact_a = ${contactRef} or contact_b = ${contactRef})`;
      const [created] = await tx`insert into people (account_id, display_name) values (${accountId}, ${contact.name}) returning id`;
      await tx`update person_contacts set person_id = ${created.id} where account_id = ${accountId} and contact_ref = ${contactRef}`;
    });
  }

  // "Not the same person" on a recommendation: two refs, either of which may be a feed author.
  async notSamePerson(accountId: number, refA: string, refB: string) {
    parseContactRef(refA);
    parseContactRef(refB);
    if (refA === refB) throw new GatewayError('Give two different contacts');
    const [a, b] = orderedPair(refA, refB);
    await this.sql`insert into person_splits (account_id, contact_a, contact_b) values (${accountId}, ${a}, ${b}) on conflict do nothing`;
    const holder = (await this.list(accountId)).find((p) => p.contacts.some((c) => c.ref === refA) && p.contacts.some((c) => c.ref === refB));
    if (holder) await this.split(accountId, holder.id, refB);
  }

  // An author the user doesn't follow becomes a person here.
  async neverMissAuthor(accountId: number, author: { ref: string; name: string; platformId: string; profileUrl?: string }) {
    parseContactRef(author.ref);
    const holder = (await this.list(accountId)).find((p) => p.contacts.some((c) => c.ref === author.ref));
    if (holder) return this.update(accountId, holder.id, { neverMiss: true });
    await this.sql.begin(async (tx) => {
      const [person] = await tx`insert into people (account_id, display_name, never_miss) values (${accountId}, ${author.name}, true) returning id`;
      await tx`
        insert into person_contacts (account_id, contact_ref, person_id, kind, name, platform_id, profile_url)
        values (${accountId}, ${author.ref}, ${person.id}, 'author', ${author.name}, ${author.platformId}, ${author.profileUrl ?? null})`;
    });
  }

  async splits(accountId: number): Promise<[string, string][]> {
    return (await this.sql`select contact_a, contact_b from person_splits where account_id = ${accountId}`).map((r) => [r.contactA, r.contactB]);
  }

  async rules(accountId: number): Promise<{ closeFriends: PersonRefs[]; neverMiss: PersonRefs[] }> {
    const people = await this.list(accountId);
    const refs = (p: Person) => ({ id: p.id, name: p.displayName, refs: p.contacts.map((c) => c.ref) });
    return { closeFriends: people.filter((p) => p.closeFriend).map(refs), neverMiss: people.filter((p) => p.neverMiss).map(refs) };
  }


  private async contactsOf(accountId: number): Promise<ContactInfo[]> {
    const capsules = await this.capsules.all(accountId);
    return capsules.flatMap((c) =>
      (c.contacts ?? []).map((p) => ({
        ref: contactRef(c.platform, p.native_id),
        platform: c.platform,
        name: p.display_name,
        username: p.username,
        profileUrl: p.profile_url,
      })),
    );
  }

  private async regroup(accountId: number) {
    const contacts = await this.contactsOf(accountId);
    const groups = await proposeGroups(this.llm, contacts, GROUPING_BUDGET_TOKENS);
    await this.sql`
      insert into person_proposals (account_id, groups) values (${accountId}, ${this.sql.json(groups as any)})
      on conflict (account_id) do update set groups = excluded.groups, proposed_at = now()`;
    await this.apply(accountId, contacts, groups);
  }

  // Writes the grouping, keeping each person's id (and so their note and flags) with the group
  // that holds most of their contacts.
  private async apply(accountId: number, contacts: ContactInfo[], proposed: string[][]) {
    await this.sql.begin(async (tx) => {
      const existing = await tx`select contact_ref, person_id, kind, name, platform_id, profile_url from person_contacts where account_id = ${accountId}`;
      const info = new Map<string, { kind: 'contact' | 'author'; name: string; platformId: string; profileUrl: string | null }>();
      for (const r of existing.filter((r) => r.kind === 'author')) {
        info.set(r.contactRef, { kind: 'author', name: r.name, platformId: r.platformId, profileUrl: r.profileUrl });
      }
      for (const c of contacts) info.set(c.ref, { kind: 'contact', name: c.name, platformId: c.platform, profileUrl: c.profileUrl ?? null });

      const merges = (await tx`select contact_a, contact_b from person_merges where account_id = ${accountId}`).map((r) => [r.contactA, r.contactB] as [string, string]);
      const splits = (await tx`select contact_a, contact_b from person_splits where account_id = ${accountId}`).map((r) => [r.contactA, r.contactB] as [string, string]);
      const groups = resolveGroups([...info.keys()], proposed, merges, splits);

      const was = new Map(existing.map((r) => [r.contactRef as string, r.personId as number]));
      const used = new Set<number>();
      const assignments: [string[], number | null][] = groups
        .map((g) => {
          const votes = new Map<number, number>();
          for (const r of g) {
            const id = was.get(r);
            if (id !== undefined) votes.set(id, (votes.get(id) ?? 0) + 1);
          }
          return [g, [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])] as const;
        })
        .sort((a, b) => b[0].length - a[0].length)
        .map(([g, ranked]) => {
          const id = ranked.map(([id]) => id).find((id) => !used.has(id)) ?? null;
          if (id !== null) used.add(id);
          return [g, id];
        });

      await tx`delete from person_contacts where account_id = ${accountId}`;
      for (const [group, id] of assignments) {
        const first = info.get(group.find((r) => info.get(r)!.kind === 'contact') ?? group[0])!;
        const personId = id ?? (await tx`insert into people (account_id, display_name) values (${accountId}, ${first.name}) returning id`)[0].id;
        if (id !== null) await tx`update people set display_name = ${first.name} where id = ${id}`;
        for (const r of group) {
          const c = info.get(r)!;
          await tx`
            insert into person_contacts (account_id, contact_ref, person_id, kind, name, platform_id, profile_url)
            values (${accountId}, ${r}, ${personId}, ${c.kind}, ${c.name}, ${c.platformId}, ${c.profileUrl})`;
        }
      }
      await tx`delete from people p where p.account_id = ${accountId} and not exists (select 1 from person_contacts c where c.person_id = p.id)`;
    });
  }
}
