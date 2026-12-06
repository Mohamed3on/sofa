# The guide build keeps passing programmes as XMLTV strings

The server's guide build passes each programme between stages as an XMLTV string and writes the joined text out, rather than parsing sources into programme records and writing XMLTV only at the end. A records rewrite was proposed (#25) and again in the 2026-12-06 architecture review, and both times it was declined. It would rework a large, working pipeline whose output is checked channel by channel against the picture, so the risk is wrong guides on screen. Build time isn't a problem. The fixes that keep coming in this area are about which guide a channel gets (its guide id), and records wouldn't change those.

Reopen this if bugs start coming from the string handling itself, for example time parsing or programmes being re-read stage to stage, rather than from guide-id choice.
