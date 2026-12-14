# Gateway

Gateway holds a copy of one person's context from every social platform they use, and lets them choose the algorithm that decides what they see.

## Language

### The user

**Core profile**:
Who the user is across all their platforms: identity, interests and communities. Derived by the LLM from their capsules, with the user's own edits kept on top.
_Avoid_: Profile (alone), user profile, persona

**Wish**:
Something the user wants to happen in their social life, such as a weekly language partner. Every mood takes active wishes into account.
_Avoid_: Goal, intention, interest

**Identity**:
Who the user is on one platform: username, display name, bio and profile link. Each capsule holds one.
_Avoid_: Platform profile, account, handle

### Platforms

**Platform**:
A social service a user can have a presence on, such as LinkedIn, Oase or Theta.
_Avoid_: Service, network, site

**Directory**:
Every platform Gateway knows about: a short list of popular global platforms, plus the European platforms from the Rebuild directory and others added by hand.
_Avoid_: Catalog, list, registry

**Platform card**:
Gateway's description of a platform: what it is for, who uses it, its features and the kinds of data it holds.
_Avoid_: Platform profile, listing

**Connection**:
The user's statement that they use a platform. Made by choosing the platform in Gateway, or implicitly by pushing a capsule for it.
_Avoid_: Integration, link, account

**Capsule**:
Gateway's copy of the user's context on one platform: their identity, posts, feed, groups, events and contacts there.
_Avoid_: Export, dump, snapshot

### Moods

**Mood**:
A named prompt, written by the user, that defines what Gateway should show them: which signals and which recommendations.
_Avoid_: Algorithm, filter, view, profile

**Current mood**:
The one mood the user is in right now. Gateway shows its signals and recommendations unless another mood is asked for by name.
_Avoid_: Active mood, selected mood

**Algorithm controls**:
Where the user shapes what they see: the current mood's prompt, its close-friends switch, the layout and the list of moods. Names the whole sheet, never a single mood.
_Avoid_: Settings, preferences

**Mood window**:
A recurring time slot, such as weekdays 07:00–09:00, during which a mood becomes the current mood by itself.
_Avoid_: Schedule, trigger

**Rule**:
Something the user requires that holds in every mood, such as never missing a person, and that Gateway guarantees rather than leaving to the LLM.
_Avoid_: Preference, setting, filter

### Output of a mood

**Signal**:
Something on a platform worth interacting with: one post, the same story posted in several places, or a digest. A signal always deep-links to every post it stands for, on that post's own platform.
_Avoid_: Recommendation, item, card

**Signal type**:
What a signal is about: a post, event, article, activity, listing, conversation or a call for help. Chosen by the LLM.
_Avoid_: Category, kind, label

**Done**:
A post the user has marked as dealt with. It never comes back as a signal, in any mood.
_Avoid_: Read, seen, archived

**Digest**:
A signal that collates several posts, possibly from several platforms, into one account of what is going on. It links to each post it draws on.
_Avoid_: Aggregate, summary

**Recommendation**:
A person, platform or group the user should connect to or join. A person recommendation often comes from a contact on one platform who is also on another platform where the user isn't connected to them.
_Avoid_: Signal, suggestion

**Nudge**:
Something the agent has prepared for the user to do themselves, such as inviting a person to lunch: a drafted message or step and a link to where it happens. Gateway never carries it out. A nudge belongs to the account, not to a mood, and stays until the user marks it done or puts it off.
_Avoid_: Suggestion, task, action, errand

**Unverified recommendation**:
A person or group recommendation that comes from the LLM's own knowledge rather than from the user's capsules. It may not exist as described, so it links to a search on the platform rather than to the thing itself.
_Avoid_: Guess, external recommendation

**Dismissal**:
The user's "not for me" on a recommendation, remembered for the mood it was made in.
_Avoid_: Hide, block, reject

### People

**Contact**:
Someone the user is connected to on one platform, by following, friending or similar. The same human on two platforms is two contacts.
_Avoid_: Friend, follower, connection

**Person**:
One human the user is connected to, grouping their contacts across platforms, or an author the user has chosen never to miss. Anyone else the user only sees in a feed is an author, not a person.
_Avoid_: Contact (for the grouped human), friend, profile, identity

**Close friend**:
A person the user marks as close. A mood can put close friends first, which Gateway guarantees as a rule; otherwise it is a hint the LLM weighs.
_Avoid_: Favourite, inner circle, best friend

**Never miss**:
A person whose every post reaches the user's feed, in every mood.
_Avoid_: Follow, pin, subscribe

**Sighting**:
A public profile on an open network that Gateway believes is one of the user's people, where the user isn't connected to them. It belongs to a person but isn't a contact. Confirming it is a merge and "Not them" is a split, so once the user connects to them there, the new contact joins the right person.
_Avoid_: Candidate identity, match, lead, suggestion

**Merge**:
The user's statement that two people are one human. Kept, and wins over later groupings by the LLM.
_Avoid_: Link, match, combine

**Split**:
The user's statement that a contact doesn't belong to a person; it becomes a person of its own. Kept, and wins over later groupings by the LLM.
_Avoid_: Mismatch, unlink, separate
