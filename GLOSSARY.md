# Gateway

Gateway holds a copy of one person's context from every social platform they use, and lets them choose the algorithm that decides what they see.

## Language

### The person

**Core profile**:
Who the user is across all their platforms: identity, interests and communities. Derived by the LLM from their capsules, with the user's own edits kept on top.
_Avoid_: Profile (alone), user profile, persona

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

**Mood window**:
A recurring time slot, such as weekdays 07:00–09:00, during which a mood becomes the current mood by itself.
_Avoid_: Schedule, trigger

### Output of a mood

**Signal**:
Something on a platform worth interacting with: one post, the same story posted in several places, or a digest. A signal always deep-links to every post it stands for, on that post's own platform.
_Avoid_: Recommendation, item, card

**Done**:
A post the user has marked as dealt with. It never comes back as a signal, in any mood.
_Avoid_: Read, seen, archived

**Digest**:
A signal that collates several posts, possibly from several platforms, into one account of what is going on. It links to each post it draws on.
_Avoid_: Aggregate, summary

**Recommendation**:
A person, platform or group the user should connect to or join. A person recommendation often comes from a contact on one platform who is also on another platform where the user isn't connected to them.
_Avoid_: Signal, suggestion

**Unverified recommendation**:
A person or group recommendation that comes from the LLM's own knowledge rather than from the user's capsules. It may not exist as described, so it links to a search on the platform rather than to the thing itself.
_Avoid_: Guess, external recommendation

**Dismissal**:
The user's "not for me" on a recommendation, remembered for the mood it was made in.
_Avoid_: Hide, block, reject

**Mismatch**:
The user's statement that two people the LLM took to be the same human on different platforms are not. Holds in every mood.
_Avoid_: Unlink, wrong match

**Contact**:
A person the user is connected to on one platform, by following, friending or similar. The same human on two platforms is two contacts.
_Avoid_: Friend, follower, connection
