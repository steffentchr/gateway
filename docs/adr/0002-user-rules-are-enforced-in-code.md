# User rules are enforced in code

Amends ADR 0001. When the user states a hard rule about what they must see, such as "never miss Anna", code guarantees it instead of trusting the prompt: every post the rule covers that isn't done is in the result, added as its own signal when the LLM left it out. The LLM still makes every judgement: what else to show, how to group and order it, and why. A rule the user sets is not a judgement Gateway makes, so enforcing it in code doesn't reintroduce a ranking function; it only stops the model from quietly dropping something the user asked never to lose.
