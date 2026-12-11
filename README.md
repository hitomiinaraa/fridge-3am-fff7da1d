# One Image: The Fridge at 3 A.M.

[![make.fun](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/hitomiinaraa/fridge-3am-fff7da1d/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/leaderboard)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d/hitomiinaraa/fridge-3am-fff7da1d/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d)

Entry for the make.fun bounty "One Image: The Fridge at 3 A.M."
(https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-fridge-at-3-a-m-fff7da1d).

One frame, one joke: the fridge door is open in a dark kitchen and the
light has caught everyone. A big pink cake is missing a whole wedge and
wears its most innocent face, eyes sliding sideways, frosting smudged
over the gap where it tried to hide the evidence. A crumb trail leads
straight to a leftover tub beside it, cheeks puffed, fork raised with a
bite of cake still on it, the stolen slice on a plate in front. A stern
milk carton reaches one long arm over the cake and points at the culprit.
Below, a row of eggs gasps. The little wall clock says exactly 3:00, a
pickle jar sleeps through the whole scandal, and there is not a single
word in the picture.

## Run it

```
node main.ts
```

Writes `/output/entry.png` (1024x1024, deterministic). Plain Node, no
dependencies: `main.ts` hand-rolls a small supersampled rasterizer
(rects, ellipses, polygons, thick lines, gradients, glows) and a PNG
encoder on top of `node:zlib`.
