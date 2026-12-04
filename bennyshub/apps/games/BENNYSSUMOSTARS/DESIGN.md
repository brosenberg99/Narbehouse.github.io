# Benny's Sumo Stars: design

Short sumo matches, sumo-themed training mini-games, a tournament career, and prize money to spend
on cosmetics for your wrestler. Cartoony 3D. Built for one or two switches under the Hub's rules
(`bennyshub/ACCESSIBILITY.md` is the authority; where this file disagrees with it, that file wins).

This file is the source of truth for the game. Update it when a decision changes.

## Status

| Milestone | What | State |
| --- | --- | --- |
| M0 | This file; match rules (`js/core`); rule tests and the press-counting bot | **Done 2026-11-22** |
| M1 | Greybox playable match: menus, settings, pause, exit, both switch modes, both Power settings | **Built 2026-11-22; waiting for Bryan and Ben to play it** |
| M2 | Character pipeline trial, then the player wrestler and two opponents in final style | Player body H-10 accepted 2026-12-02; opponents Mochi and Crane built; all three repainted clean toon; rebuilt for customization; all three in the game. **Done 2026-12-02** (Bryan accepted) |
| M3 | Tournament loop, money, mini-game frame, Chanko Feast, Smash It | **Built 2026-12-03; waiting for Bryan and Ben to play it** (see "M3 notes") |
| M4 | Shop, cosmetics, create-your-wrestler; Big Lift, Salt Toss, Stomp Along | Not started |
| M5 | Full cast, arena art, sound, How to Play, graphics quality, balance | Not started |
| M6 | Hub registration, pull request, Ari's playtest | Not started |
| V1 | Japanese voice listening trial | Not started |
| M7 | Recorded referee, caller, grunts and crowd | Not started |

Not on the Hub yet: no `games.json` entry, no thumbnail. The folder is unlisted until M6.

## Decided (Bryan, 2026-11-22)

- 3D toon look, fixed three-quarter ring-side camera, detailed rigged wrestlers on one shared skeleton.
- Tournament days (one training mini-game, then one match) plus a Free Play menu with no stakes.
- One player wrestler now. The save holds a list of wrestlers so a stable can be added later.
- The default match control has no deadline: pick a move. The timed form is optional and adds a
  power meter after the pick.
- Five training mini-games: Chanko Feast, Big Lift, Salt Toss, Stomp Along, Smash It.
- No rapid pressing anywhere. The Hub's input guard filters fast repeats, so mashing cannot work.
- Ari playtests once there is a working build; there is no design-review step before that.

## The match

The ring is a line. Position runs from -5 (you are out) to +5 (the opponent is out). Each wrestler
has 3 Balance. Push the opponent out, or drop their Balance to zero, and you win.

A bout is a run of **exchanges**. In each one:

1. The action stops at the clash and the opponent shows a **tell**, spoken and animated:
   "Mochi Mountain is leaning in low."
2. You scan **Push, Throw, Side-step, Pause**. The scan opens on the blank. There is no deadline.
   After every answer the highlight goes back to the blank, so a double press never answers the
   next exchange.
3. The exchange resolves. **Push beats Throw. Throw beats Side-step. Side-step beats Push.**

| Tell | They mean to | The answer |
| --- | --- | --- |
| leaning in low; hands up ready to shove | Push | Side-step |
| reaching for your belt; arms open wide | Throw | Push |
| shifting their feet; glancing to the side | Side-step | Throw |

What a winning move does:

| Move | Effect |
| --- | --- |
| Push | Takes 2 steps of ground (1 if weak, 3 if strong) |
| Throw | Takes 1 Balance and 1 step |
| Side-step | Takes 1 Balance and 1 step; from your own half it takes 2 steps, turning the bout round |

- **Same move from both:** a clash. The stronger wrestler usually gains one step. Two side-steps
  just circle.
- **Holding firm:** sometimes the loser of the matchup holds, and it becomes a clash instead.
- **Tired legs:** from exchange 4 every winning move takes one more step, and from exchange 7 two
  more, so bouts speed up instead of dragging.
- **Last Stand:** the first time a wrestler would go out, they catch themselves on the edge. If
  they win the next exchange they escape with 2 extra steps. Each wrestler gets one.
- **Final exchange:** exchange 8 always ends the bout. Whoever holds more of the ring drives the
  other out ("Final Drive").
- The winning technique is announced by a plain name with the sumo word after it (Push Out,
  *oshidashi*).

### Settings that change the match

| Setting | Values | What changes |
| --- | --- | --- |
| **Power** | Automatic (default) / Timed Press | Timed Press adds a power meter after each pick |
| **Meter Speed** | Very Slow (default) / Slow / Normal | 6 / 4 / 2.5 seconds per pass; also one lap of the Chanko Feast bowl, so it is always on |
| **Opponents** | Gentle (default) / Even / Tough | See below |

All three sit in the game-options part of Settings, reachable from the main menu and from Pause.

**Power: Timed Press.** After the pick a marker sweeps along a bar by itself. One press of either
switch stops it. Green is 40% of the bar, so at Very Slow the marker is in green for 2.4 seconds on
every pass. The press counts from the moment the switch goes down, and the marker stands still for
as long as a switch is held, on Pause, in Settings and when the window loses focus. A stop outside
green makes the move weaker (70% at worst). It never loses the exchange. The meter is the same in
one-switch and two-switch play.

| Stop | Power |
| --- | --- |
| Centre band | 130% |
| Green | 115% |
| Just outside green | 85% |
| Far outside | 70% |
| Power: Automatic | 100% |

**Opponents.**

| | Gentle | Even | Tough |
| --- | --- | --- | --- |
| The tell is true | always | 68% | 62% |
| The game names a good answer | yes | no | no |
| Opponent strength | 85% | 100% | 115% |
| Opponent holds firm when beaten | never | 20% | 22% |
| You hold firm when beaten | 35% | 15% | 5% |

**No dead ends.** A tournament loss still pays and the tournament carries on. Free Play has a
**Friendly Match** where you cannot lose: you steady yourself at the edge, keep your last Balance,
and win the final exchange. An accidental press costs at most one exchange.

### Opponents

Made-up ring names. Each has a habit a player can learn.

| Wrestler | Strength | Habit |
| --- | --- | --- |
| Mochi Mountain | 90% | Loves to push |
| Windy Crane | 95% | Quick on the side-step |
| Thunder Drum | 100% | Pushes, then throws |
| Iron Kettle | 110% | Goes for the belt |
| Grand Tsunami | 120% | The champion; hard to read |

### Press budget

A bout is never more than **8 choices**, and the in-play scan never has more than 4 stops after the
blank. `tests/bout.test.cjs` enforces both. Measured by the bot over 2,000 bouts per row
(`node tests/bot.cjs`), with the bot answering the tell every time:

| Opponents | Wins (weakest to strongest opponent) | Choices per bout | Space presses per bout (two switches) |
| --- | --- | --- | --- |
| Gentle | 100% | 3.3 to 4.0 | 7 to 8 |
| Even | 95% to 86% | 5.7 to 6.6 | 12 to 13 |
| Tough | 86% to 71% | 6.2 to 7.1 | 13 to 14 |

Pressing at random wins 64% to 79% on Gentle, 38% to 56% on Even and 27% to 46% on Tough. On Tough
about a third of bouts go to the final exchange. These numbers are a starting point; they get
tuned after people have played M1.

## Training mini-games (M3, M4)

Each has a no-deadline form, which is the default. Where a meter makes sense, Power: Timed Press
adds it. Each pays money and gives a small boost for that day's match.

**The one exception is Chanko Feast** (Bryan, 2026-12-03): its bowl is a gentle timing game for everyone, with
Power: Automatic too. Nothing is ever lost on a miss, there is no deadline (the marker just keeps circling), the
spots are wide, and the speed follows Meter Speed (Very Slow by default).

| Game | No-deadline form | With Power: Timed Press |
| --- | --- | --- |
| Chanko Feast | Timed for everyone: press when the marker circling the bowl's rim is on a sweet spot. One more spot each bowl; a miss ends the feast | the same |
| Big Lift | Pick effort: Steady, Strong, Everything. More effort, more risk of a slip | stop the power meter |
| Salt Toss | Pick a target from a short list | the aim sweeps by itself; one press throws |
| Stomp Along | Copy the pattern (Left, Right, Clap), untimed | the same |
| Smash It | Pick the strike that suits the object (Chop, Palm, Headbutt) | then stop the power meter |

All five share one frame: intro card, rounds, result card, payout.

### Chanko Feast: the bowl

Bryan's design, 2026-12-03. A round soup bowl sits top-centre on screen with sweet spots on its rim. A marker (a ball
on the rim, with a spoon-handle line from the middle) circles the rim at a steady speed and never stops.

- **A bite:** either switch, a click, or a tap on the bowl, counted on the press (the release is swallowed, as with
  the power meter). On an uneaten sweet spot it eats it (the spot turns to a thin dashed line). On bare rim, or on a
  spot already eaten, it is a miss and the feast ends. Everything eaten is kept.
- **Bowls:** bowl n has n spots, 1 to 5, so at most 15 bites. Same speed and spot size every bowl (Bryan: only one
  more spot). Spots are 36 degrees wide (plus 4 degrees of grace each side), at least 60 degrees apart centre to
  centre, and never within 40 degrees of the top, where the marker starts.
- **Speed:** one lap is 6 / 4 / 2.5 s by Meter Speed (Very Slow default). At Very Slow a spot is under the marker for
  over half a second, with at least a calm second between neighbouring spots. The marker waits at the top while the
  prompt is said, then starts.
- **Seeing "now":** the spot under the marker swells and gets a yellow edge, and the ball turns yellow. Spots are
  striped bands with white edges, so nothing depends on colour alone.
- **Between bowls, a CHOICE:** Next Bowl, then Pause, opening on the blank. That is the rest, and the place for Pause
  and I Need Help. While the marker circles there is nothing to scan (one press is a bite); Escape still pauses
  for a helper, and the marker freezes whenever the window is not active.
- **Pay:** 2 coins a spot plus 3 a finished bowl (all 5 bowls: 45 coins); boost 1% a spot (15 spots: 15%).
- **Saved as it goes** in a tournament: leaving mid-bowl comes back to the same bowl with the same spots eaten, the
  marker starting again from the top. A save from the old version starts a fresh feast.
- **3D:** finished bowls stack on the table beside the pot; a miss is a startled wobble.
- **Size (Bryan, after playing it):** the bowl is up to 420 px across (44% of the window's short side), and the camera
  tilts up 1.3 m for this game only, so the wrestler and table sit between the bowl and the caption (checked at
  1280x800 and 1920x1080).

## Tournament and money (M3, M4)

- A tournament is 5 days. Each day: Today's Training (the offered game, Pick Another, or Skip Training), then a match.
  Skipping goes straight to the match with no training prize and no boost (Bryan, 2026-12-03).
- Ranks rise with results. Plain names are spoken alongside the sumo terms.
- Money comes as prize envelopes: wins, losses (smaller), mini-games, finishing a tournament.
- Built in M3 (numbers are a first guess, tuned after play; `js/core/career.js`): a win pays 50 coins, a loss 20,
  training 5 to 39 by score, finishing 50 + 10 per win (+100 for five of five). Ranks only go up: three wins of five
  moves up one rank, five of five two. The five days meet the cast weakest to strongest, champion last; the full cast
  (M5) will pick by rank. Training boosts that day's match by up to 15% strength. Free Play pays nothing.
- The shop has categories (Belt, Hair, Headwear, Face, Ceremony Apron, Entrance, Salt) as paged 3x3
  picture grids. Scanning onto an item shows it on your wrestler. Items you can afford come first;
  the rest say how much more they need. Prices are simple and nothing is ever lost.
- Save keys: `sumostars:v1` (progress, with `wrestlers` as a list and `active`) and
  `sumostars:settings:v1`. Saved as play happens. Reset Progress takes two selects.

## Customization (decided by Bryan, 2026-12-02)

Create-your-wrestler and the shop (M4) both show choices live on the wrestler, so the models are built for it
from the start:

- **Three builds** on the one skeleton: Standard (the player body), Round (Mochi's) and Tall (Crane's). The
  player picks one in create-your-wrestler; opponents use them too, told apart by skin, face, hair and belt.
- **Clean toon paint** (flat colours, faces drawn as clean shapes; Bryan rejected the paint sampled from the
  concept as a final product). Each model ships a **region map** (skin, hair, trunks) instead of fixed colours,
  so skin tone, hair colour and belt colour or pattern are painted exactly by the game.
- **Faces are drawn by the game** from shape files (eyes, brows, mouth, blush) onto a flat face area of the
  texture. Face choices and Face shop items (face paint, marks) are more shapes on the same layer.
- **The topknot is a separate piece** on the head: Hair items replace it, Headwear hides it, so hats never
  clip through it.
- **Fit points in every model** (head top and size, belt front, palms) place Headwear, the Ceremony Apron and
  Salt on any build. The apron is fitted per build and worn only in the entrance and win poses.
- Shop categories stay as listed above: Belt, Hair, Headwear, Face, Ceremony Apron, Entrance, Salt.

## Tone

Celebratory and respectful. Wrestlers are athletes with playful ring names and personalities. No
jokes about bodies and no caricatured accents. Speech is short, and is spoken on focus, on
selection and on every outcome.

## Characters (M2)

Every wrestler uses one shared skeleton, so animations, cosmetic attachment points and proportions
stay consistent across the cast. The base is Sphere Splash's character system (Quaternius base
characters and animation library, CC0; toon colours painted by bone; ink outline; IK moves over
clips). Detail is added in two trial steps, compared on one wrestler before the cast is made:

- **A:** sumo proportions sculpted into the base, with generated heads, topknots and accessories
  attached to bones.
- **B:** whole generated bodies fitted to the same skeleton by a Blender script.

Either must deform cleanly in push, stomp and fall poses, read clearly at match distance, carry a
hat and a belt without clipping, and hold 60 fps on a Surface Pro within about 150 draw calls.

Until then wrestlers are greybox figures behind the same `wrestler.js` interface.

### Character build (trial result, 2026-11-22)

Route chosen: a concept image of the wrestler with arms lowered about 40 degrees, a generated mesh, and a
Blender script that fits the shared skeleton to that body and binds it. Bryan accepted the result: "thick
arms that rub the trunk of the body are common for this build". The recipe, the scripts and every lesson
are in `D:\Projects\Assets	oolslender\README.md`; the accepted body is `Assets\sumo-stars\lab\A-04-asym0.0`.
Not done: head texture (face and hairline), loading it in the game.

### Joint fixes after the first pose sheet (2026-11-23)

Bryan's review of the authored poses found three rig faults, all fixed in the rig script
(`Assets/tools/blender/README.md` has the detail). Current body: `Assets/sumo-stars/lab/A-07-helpers`.

- **Hip joint** was three-quarters of the way out to the body's edge; now inside the trunk.
- **Head joint** was in the scalp; now at the neck crease. This also brought the painted face back.
- **Knee** was too low and caved in when bent deep. Raised, and the skeleton gained **4 helper bones**
  (`knee_l/r`, `hip_l/r`) that turn half as far as the shin / thigh.

**Game requirement:** `wrestler.js` must set each helper to half its driver's rotation (after the mixer each
frame, or as extra clip tracks at load). Library clips have no tracks for them.

### Poses and animation (Bryan's review of the references, 2026-11-22)

References are in `Assets\sumo-stars\pose-refs`. Each pose is authored once on the shared skeleton.

| Pose | Reference | Bryan's note |
| --- | --- | --- |
| Starting crouch | 01-start-crouch | Good, if it comes with a decent idle and breathing movement |
| Grapple | 02-grapple-b | Good. Watch for clipping between the two bodies in the game |
| Push | 03-push | Good. Check how the hands line up against the other body in the game |
| Throw | 04-throw-d (to confirm) | Real sumo throws grip at or near the belt and topple the opponent with his own momentum |
| Side-step | 05-side-step-c (to confirm) | Needed more work; the single-figure versions read as walking |
| Driven back | 06-driven-back | Good. Needs a good animation cycle to sell it |
| Leg stomp | 07-leg-stomp-b | Good |
| Fall | 08-fall-b | Good |
| Win | 09-win | Good |

**Loser ragdoll (Bryan's idea).** The loser tumbles in a silly, physical way as they go down. To try once
the body is in the game: a simple physics tumble on the skeleton, taking over from the fall pose. It must
stay funny and harmless, never look like an injury, and settle within a couple of seconds so it does not
delay the result. Offer it with a setting if it proves too busy for some players.

## Voices (V1, M7)

Device speech first. Later: a recorded referee (*hakkeyoi*, *nokotta nokotta*, *matta nashi*), the
caller's name chant, effort shouts and crowd calls, made with local models only. No licensed pack of
these calls exists, so the route is a listening trial with the installed models, then a recorded
performer if the shouts fall short. Recorded audio gets its own licence file; it is not covered by
the code's MIT licence. A Japanese speaker checks the call script and pronunciation before release.

## Code layout

| Path | What |
| --- | --- |
| `js/core/rng.js` | Seeded random numbers. Rules never call `Math.random` |
| `js/core/bout.js` | One bout: `create`, `next`, `choose`. State is plain JSON |
| `js/core/opponents.js` | The cast, their intent and what they show |
| `js/core/meter.js` | Power meter maths and the freezable clock |
| `js/core/words.js` | Rule results to short spoken lines |
| `js/core/career.js` | Tournament days, ranks, prize money; a tournament lives on the wrestler in the save |
| `js/core/training.js` | The mini-games, all with one shape (`create`, `view`, `meter`, `choose`, `result`) |
| `js/settings.js` | The game's own settings and saved progress |
| `js/sound.js` | SafeAudio effects; speech helpers over the Hub voice manager |
| `js/world.js` | three.js ring and the training scenes (props, breaking objects); the real wrestlers (three builds, painted from region maps, faces drawn) and the greybox fallback; shows what the rules decided |
| `models/` | `<build>.glb`, `<build>-regions.png`, `builds.json`, `faces.json`, `poses.json` (written by `Assets/tools/blender/export_game.py`) |
| `js/input.js` | Switch input: shared choice scan, plus the meter press |
| `js/ui.js` | Screens, the match bar, settings rows |
| `js/game.js` | Flow of play: the match, the training frame, the tournament days, Pause, the meter |
| `tests/dom-smoke.cjs` | Whole sessions through the real page (needs jsdom) |
| `tests/bot.cjs` | Plays bouts through the rules and counts presses |
| `tests/*.test.cjs` | Rule tests (`career.test.cjs`: tournament, money, both training games) |

`js/core` modules load in Node (`require`) and in the page (`window.SUMO.<name>`). They have no
page, no timers and no unseeded luck, so the same seed always plays the same bout.

`tests/` and this file are not published (the site build leaves out `tests/`, `tools/` and `.md`).

## M1 notes (2026-11-22)

What exists: main menu (Play Match, Friendly Match, How to Play, Settings, Exit Game), opponent
pick, the match, Pause (Continue, Restart Match, Settings, How to Play, I Need Help, Main Menu, Exit
Game), result card (Play Again, Pick Opponent, Main Menu). Wrestlers and arena are greybox shapes.
No tournament, mini-games, money or shop yet.

How each state is classified (ACCESSIBILITY.md section 4):

| State | Kind | Notes |
| --- | --- | --- |
| Every menu, the opponent pick, the result card | CHOICE | Opens on the blank; Enter there does nothing |
| Picking a move | CHOICE | Push, Throw, Side-step, Pause. No deadline. Opens on the blank each exchange |
| A move playing out | neither | No choices for about 1.5 to 3 seconds; presses do nothing |
| The power meter (Power: Timed Press) | MECHANIC | Keeps sweeping until either switch is pressed; counts at the press; its release is swallowed |

Pause is a scan stop whenever moves are offered. There is no hold-to-pause and no other hold in
the game. While the meter sweeps there is no Pause stop: one press stops the meter, and Pause is in
the scan that follows. Escape also pauses (and freezes the meter) for a helper at the keyboard.

Checked in Chrome through the local preview with real key events, 2026-11-22:
- Two switches: blank stop both ways, inert Enter on the blank, held Space scanning backwards,
  a setting change keeping the highlight, Meter Speed joining the scan only when it applies,
  Back landing on the row it came from, Pause and Continue returning to the same exchange.
- One switch (Auto Scan, 1 s): a whole bout with Enter alone, including the meter.
- Timed Press: the meter stops on the press; a release 4 seconds later changes nothing; the meter
  stands still while paused.
- Layout at 1280x800 and 760x540.
- A slow-drawing window (2 frames a second) no longer slows the game: moves finish on real time.

Bryan's first play (2026-11-22): "seems ok for now". Two directions from it, both started in the greybox:
- **Tells must read from the animation alone**, alongside speech and text. Each tell now has its own
  shape and its own movement: Push is low with hands up, surging forward; Throw stands tall with arms
  wide and turning shoulders; Side-step turns half away and steps from foot to foot.
- **The wrestlers stay in contact.** While the player chooses, the two are locked in a leaning
  grapple, hands on each other, swaying together as a pair. Proper contact (hands that land on the
  other body, bellies that press without passing through) is a requirement for the M2 characters:
  use IK to pin hands to the opponent, as Sphere Splash pins hands to the ball.

Not yet checked: Parking, Space Brake and Wait for Speech settings by hand; Firefox; a tablet;
running inside the Hub's frame (Exit Game was checked standalone only); real switches. Speech was
checked by the headless test, not by ear.

Not done yet, on purpose: Hub graphics-quality setting (M5), tutorial video, Hub registration (M6).

## Running the tests

From the repo root:

```
node --test "bennyshub/apps/games/BENNYSSUMOSTARS/tests/*.test.cjs"
node bennyshub/apps/games/BENNYSSUMOSTARS/tests/bot.cjs        # the press and win-rate table
```

Whole sessions through the real page, with the hub's real scanner (two switches, then one switch
with Timed Press). jsdom is not a hub dependency, so point at an install of jsdom 24 (newer
versions dropped the loader this harness uses):

```
JSDOM=<dir>/node_modules/jsdom node bennyshub/apps/games/BENNYSSUMOSTARS/tests/dom-smoke.cjs
```

To play it: `npm start` in the repo root, then open
`http://127.0.0.1:4173/bennyshub/apps/games/BENNYSSUMOSTARS/index.html`.

## Open questions

1. Is a fourth move (Brace, to win back Balance) worth a fifth scan stop?
2. Should two-switch play get a faster optional layout later, with Space and Enter as two direct moves?
3. The full opponent cast. (Rank names, Bryan 2026-12-03: keep the plain names for now, each with its sumo term:
   Beginner, Learner, Third Division, Rising Star, Pro, Top Division, Junior Champion, Champion in Waiting, Champion,
   Grand Champion.)
4. Gentle bouts last 3 to 4 choices. Is that too short to feel like a match?
5. ~~Skip training?~~ Decided (Bryan, 2026-12-03): yes, Skip Training on the day card.
6. ~~Restart in tournaments?~~ Decided (Bryan, 2026-12-03): do what the Hub's football and baseball seasons do. Pause in
   a tournament has no Restart, and a match or training game left part-way resumes where it stopped.

### Contact poses with an opponent (2026-11-23)

- Grapple, push, throw and side-step are now authored against a second wrestler, with hands placed by a reach
  solve (`Assets/tools/blender/sumo_contacts.py`). Sheets: `Assets/sumo-stars/lab/poses-08/duo-sheet.png` and
  `pose-sheet.png`. New opponent-side poses: `thrown`, `lunge`. `poses.json` carries where the opponent stands.
- Stomp re-posed: body tips 50 degrees, hip turns 70 (was 30 / 105), which stops the trunks warping.
- Limits of this build: arms too short to reach the belt round an opponent or the floor when seated, so grips
  are on the opponent's sides and the fall has no hand on the floor.
- Game requirement: for a side-step, the dodging wrestler steps AWAY from the camera (mirror the pose as needed)
  so the opponent passes in front and stays visible.

### Longer limbs (2026-11-23)

- Bryan: iterate on the model to fix weak poses; keep a solid sumo build and whatever animates properly.
- Player body is now `Assets/sumo-stars/lab/A-08-limbs` (the A-07 body with arms x1.25/1.3 and legs x1.35/1.5,
  made by `Assets/tools/blender/reshape.py`; same mesh, face, paint, rig and helper bones). Height 1.91 units.
- Sheets: `Assets/sumo-stars/lab/poses-09/pose-sheet.png`, `duo-sheet.png`, `views-stomp.png`, `views-crouch.png`.
- Cast guidance: ask for these proportions in future concepts (or reshape after rigging) so every wrestler can
  reach an opponent's belt.
- Still open: fall has no hand on the floor; palms/fingers are not posed; face and belt-edge paint.

### Pose pass on the A-08 body (2026-11-23)

- Fall leans back about 64 degrees and props on both hands; grapple and throw grips tightened; push has palms
  forward. Current sheets: `Assets/sumo-stars/lab/poses-10/` (pose-sheet, duo-sheet, views-fall).
- Not fixable by posing: fingers. The finger bones carry no skin weights, so hands stay open mitts until the
  rig gets finger (or one "fist") weights.

### Hands (2026-11-23)

- Player body is now `Assets/sumo-stars/lab/A-09-hands`: A-08 plus a fist curl. The hands are mittens, so all
  fingers close as one flap on `middle_01_l/r` and `middle_02_l/r`; the thumb is fixed. Poses carry a fist
  amount (fists in crouch and win, grips in grapple and throw, flat palms in push). Sheets:
  `Assets/sumo-stars/lab/poses-11/` (pose-sheet, duo-sheet, hand-sheet).
- Game note: the baked poses in `poses.json` already include these bone rotations; nothing extra to drive.
- Surface work (face, hairline, belt edge, real texture instead of vertex paint, toon shading and outline) is a
  later paint/texture step, not part of rigging.
- Bryan (2026-11-23): hands do not need articulated fingers, only to move naturally (e.g. bend back flat on the
  floor when fallen), unless losers are ragdolled later. Wrists are now placed by the pose tool: palms flat on
  the floor in the fall, palms forward in the push. Sheets: `Assets/sumo-stars/lab/poses-12/`.
- Wrist joint fix (2026-11-23, Bryan spotted it): elbow and wrist were on a straight shoulder-to-fingertip
  line, which put the wrist at the skin under a drooping hand. Both joints are now centred in the arm and the
  wrist sits where the arm narrows. Player body: `Assets/sumo-stars/lab/A-10-wrists`; sheets
  `Assets/sumo-stars/lab/poses-13/` (pose-sheet, duo-sheet, hand-sheet, views-fall/push/crouch/win/stomp).
- Victory pose (Bryan, 2026-11-23): fists turned so the curled fingers face the front, as in the reference.
  Current sheets: `Assets/sumo-stars/lab/poses-14/`.
- Victory fists, second pass: the first version twisted the whole 91 degrees at the wrist and wrung it. Twist
  is now shared, 60% forearm and 40% wrist. Current sheets: `Assets/sumo-stars/lab/poses-15/`.
  Game note for later hand animation: never spin a hand at the wrist alone; put most of a twist on the forearm.
- Pose pass 3 (2026-11-23): push palms reach the chest; throw hand reaches the belt knot; stomp leg higher
  (body tips 54, hip 82); side-step re-staged as the moment after the dodge (the wrestler has swung round and
  shoves the back of the opponent who charged past), which reads from ring-side with both bodies visible.
  Current sheets: `Assets/sumo-stars/lab/poses-16/`.

### Contact without clipping (2026-11-23)

Decision: body-to-body clipping is solved when the poses are authored, not in the game.
- Every contact pose is a PAIR: the wrestler's pose, the opponent's pose, and where the opponent stands and
  faces (`poses.json` -> `duos`). The pose tool measures how far one body is inside the other and each pair is
  tuned until nothing is deeper than about 4 cm. Sheets and the report: `Assets/sumo-stars/lab/poses-17/`.
- The game moves the two wrestlers to the pair's spacing as the contact pose blends in (a short slide, hidden
  in the clash), then plays both poses. No collision solving at run time, so the authored positions hold.
- This relies on the cast sharing one skeleton and similar proportions. A noticeably bigger or smaller opponent
  needs the spacing scaled by its girth, and its pairs re-checked with the same tool.
- Between contact poses (walking in, being driven back) the wrestlers are kept at least one body depth apart by
  the ring-position logic, so bodies only meet inside authored pairs.
- Grapple is now one arm over, one under, heads offset; throw has the opponent passing the thrower's side.
  Throw and side-step both put one body nearer the camera: stage them so the opponent is on the far side or
  mirror as needed.
- Arms bending like tentacles (Bryan, 2026-11-23): the elbow blend had grown to 35 cm on a 23 cm forearm.
  Re-cut to a 15 cm band; hand twist capped at 75 degrees. Player body: `Assets/sumo-stars/lab/A-11-elbows`;
  sheets and overlap report: `Assets/sumo-stars/lab/poses-18/`.
- Arm skin creasing (Bryan, 2026-11-23): elbows and wrists now have half-turn helper bones like the knees.
  Player body: `Assets/sumo-stars/lab/A-12-skin`; sheets `Assets/sumo-stars/lab/poses-19/`.
  **Game requirement, updated:** eight helper bones must be set to half their driver's rotation whenever a
  library clip is playing: `knee_*` (calf), `hip_*` (thigh), `elbow_*` (lowerarm), `wrist_*` (hand).
  The baked poses in `poses.json` already contain them.
- Shoulder flattening "like tin foil" in the grapple (Bryan, 2026-11-23): the upper arm swings 115 to 135
  degrees in the contact poses, through one blend. Added a half-turn shoulder helper. Player body:
  `Assets/sumo-stars/lab/A-13-shoulders`; sheets `Assets/sumo-stars/lab/poses-20/` (arms-close.png).
  **Game requirement, updated again:** TEN helper bones at half their driver: `knee_*` (calf), `hip_*` (thigh),
  `elbow_*` (lowerarm), `wrist_*` (hand), `shoulder_*` (upperarm).

### Second concept (2026-11-23)

Bryan: little urgency, get the quality up; take what was learned and try a new concept.
- New concept prompt with the lessons built in (long limbs, straight mitten hands, clear gaps, short trunks,
  green backdrop): `Assets/sumo-stars/concepts/v2/` (prompt file and candidate sheets).
- Trial body V-02 (`Assets/sumo-stars/lab/v2/V-02h`): twice the mesh detail, limbs long enough without
  stretching, same joint and helper-bone pipeline. Comparison: `Assets/sumo-stars/lab/v2/rest-compare.png`.
- Awaiting Bryan's choice of concept before paint and before re-tuning the contact poses for the new body.
- Bryan chose the five-heads concept (`player-v2d-s1-hands.png`). Player body is now
  `Assets/sumo-stars/lab/v2/V-02p`: new mesh (30,000 vertices), same skeleton and ten helper bones, and a baked
  2048 TEXTURE in place of vertex paint (face features, hairline, trunks edge are sharp). The GLB carries the
  texture. Sheets: `Assets/sumo-stars/lab/v2/poses-02/` (pose-sheet, duo-sheet, contact-close, paint-sheet).
- Contact spots are now named places found on the loaded body, so the pose tables carry to the rest of the cast.
- Open on this body: hard seam at the outer hip in deep bends; fingers are still fused; stomp and fall poses
  were tuned for the first body's limits and could now go further.

### New body pipeline and the first real wrestler in the game (2026-12-02)

- The body is now built by one command, `Assets/tools/blender/make_body.sh` (MakeHuman trunk and limbs wrapped
  onto the sculpt, the sculpt's own head, hands and feet stitched on, nose from the concept, cleanup, helper bones,
  trunk relax, texture, automatic rig score, poses). Tools are in git (local repo in `Assets/tools/blender`).
  Bryan accepted body **H-10** (`Assets/sumo-stars/lab/hybrid/H-10`).
- In the game: `models/wrestler.glb` (H-10, 1.8 MB with its texture) and `models/poses.json` (every pose as a
  turn per bone, helper bones included at half their driver, so the game drives them by playing the pose).
  `js/world.js` `makeRealWrestler()` keeps the greybox interface; the greybox still plays when the model cannot
  load (no WebGL, opened from a file, a test page). Opponents reuse the body with their own skin tone and belt
  colour (texture recoloured at load). Toon shading, as the rest of the ring. Bodies stand as close as the
  poses were authored (bellies meet), not at the greybox spacing.
- Game pose -> Blender pose: idle = 35% of the crouch, grapple, push, throw, side = sidestep, reel = driven,
  cheer = win, fall, thrown, lunge. (The falls used the greybox tip-over at first; see "M2 finish" below.)
- Open: the game pairs poses that were not authored together (a grapple against a push tell), so heads can
  touch; opponent skin tones are a straight recolour; the model is not committed yet (see below).
- **Repo decision (Bryan, 2026-12-02): stay in the hub repo, commit finals only.** Ari's own-repo route makes a
  game online-only (no offline play for Ben) and is meant for games over ~100 MB; Sumo Stars is ~3 MB. Only
  ACCEPTED models are committed to `models/`; trial bodies stay in `Assets/sumo-stars/lab` (outside git). Revisit
  if recorded voices (M7) push the game toward 100 MB.
- Offline manifest: not regenerated on this branch (the game is unlisted until M6; regenerating on this Windows
  checkout rewrites every entry because of line endings). Regenerate at M6 from a clean checkout.

### Models rebuilt for customization; all three builds in the game (2026-12-02)

What Bryan decided in "Customization" is now in the models and the loader (Bryan accepted the result, 2026-12-02):

- **Three builds** in `models/`: `standard.glb` (H-10, the player), `round.glb` (Mochi M-02), `tall.glb`
  (Crane C-02), ~1.4-1.6 MB each. `models/wrestler.glb` is gone. Opponents name a build in `LOOKS` (`world.js`):
  Mochi and Drum round, Crane and Tsunami tall, Kettle standard. The poses (authored on standard) play on all three
  (one skeleton); spacing adds each build's belly size (standard 0.41 m, round 0.46, tall 0.37 from the centre line).
- **Region map** `<build>-regions.png`: R trunks, G hair, soft edges. The game paints skin, belt and hair
  colours from `LOOKS` (`textureFor`): no more guessing colours from the picture.
- **Face island**: the front of the head has its own square of the texture (top-right fifth), projected
  straight from the front. `models/faces.json` holds every face as shapes in metres from the nose, so any face
  goes on any build; `builds.json` says where each build's nose is on its island. The game draws the face
  (`paintFace`: blush, mouth, brows, eyes with optional white and lid, highlight), as the Blender tools draw it.
- **Topknot** is its own primitive (material `Topknot`); `look.topknot = false` hides it, and the skull underneath
  is closed and rounded. Wrestler objects expose `topknot` and `socket(name)`: `head_top`, `belt`, `hand_l`,
  `hand_r` (bones that pose with the body). `builds.json` `fit` has head size, knot base, belt height and waist.
- Made by `Assets/tools/blender`: `game_parts.py` (topknot, sockets, fit; now step 4c of `make_body.sh`),
  `paint_texture.py style=toon` (face island, region map, paint.json, two materials), `export_game.py` (copies
  the builds in and writes `builds.json` and `faces.json`).
- Open: a face from another build is placed by its nose and kept at its real size; it fits well enough on these
  three heads, but M4 face choices may need per-build nudges. Nothing uses the sockets yet (Headwear, Apron and
  Salt are M4).

### M2 finish: the models' own falls, heads kept apart (2026-12-02)

- **Endings use the authored poses** (real models only; the greybox still tips over). A bout lost by a fall:
  the loser sits down hard (`fall`), sliding back a little. Out of the ring: thrown out = `thrown` (stumbling),
  slip past = `lunge` (overreaching past the side-step), push out and the Final Drive = `driven`.
- **Heads never pass through each other.** The tell and the exchange pair poses that were not authored together
  (a grapple against a push tell, a push against a throw). At load the game measures each build's head centre in
  every pose (`fit.json` head centre riding on the head bone); each frame, if the two heads would be closer than
  their sizes allow, the wrestlers ease that much further apart (`headShortfall`, `sepNow` in `world.js`).
  Authored pairs already keep their heads apart, so their spacing is unchanged.

## M3 notes (2026-12-03)

What exists: main menu (Start / Continue Tournament, Free Play, How to Play, Settings, Exit Game; the card shows rank
and coins). Free Play (Match, Friendly Match, Training, Back). A tournament day card (Day n of 5, rank, coins,
today's opponent; Training: the offered game, Pick Another Training, Main Menu; once trained, Wrestle). Training
intro card, rounds, result card with the prize envelope and the boost, then straight to the match. Match result
cards in a tournament pay an envelope and offer Next Day (Finish Tournament on day 5). Tournament end card: record,
finishing envelope, the tournament's total, promotion. Everything is saved as it happens.

**Tournaments follow the Hub's season games** (football and baseball save after every play and have no Restart in
Pause): in a tournament, Pause has Continue, Settings, How to Play, I Need Help, Main Menu ("Saved: carry on from
here later") and Exit Game. The match or training game under way is kept with the day (`day.live`) and saved after
every exchange or round, so Main Menu, closing the game or a crash all come back to the same exchange, ring position
and bowls. Free Play keeps Restart Match and Restart Training.

The mini-game frame: every game is a rule module with one shape (`js/core/training.js`) and the page runs them all
the same way (`game.js` training section): intro card, rounds, result card, payout. Each round is a CHOICE (opens on
the blank, no deadline, Pause is the last stop); Power: Timed Press adds the shared meter after a pick where the game
asks for it. A round whose view has a `rim` is Chanko Feast's bowl instead (below). Big Lift, Salt Toss and Stomp
Along (M4) only need a rule module and their props.

- **Chanko Feast** (redone 2026-12-03 to Bryan's design; the first version, push-your-luck One More Bowl / Stop Here
  with hiccups, was not engaging): see "Chanko Feast: the bowl" below.
- **Smash It**: three objects, one for each strike, shuffled. The rule is one word in each name: Chop thin things,
  Palm heavy things, Headbutt paper things. Right strike: 10 points (Timed Press: 7 to 13, and it breaks harder);
  wrong strike: it wobbles, 3 points. Opponents: Gentle names the good strike, as in a match.
- 3D: the player stands alone with placeholder props (a table with a stew pot and a growing stack of bowls; each
  object built of six slices that crack in two, smash, or fly to pieces by how hard the strike landed). Strike poses
  reuse the match poses (Chop = throw, Palm = push, Headbutt = lunge) until M5 animation. Flat objects are turned
  toward the camera so they read from ring-side.

Checked 2026-12-03: rule tests (42); `tests/dom-smoke.cjs` now also plays a whole tournament by two switches (Pick
Another, Skip Training, Pause inside a training round with no Restart, leaving mid-bout and reloading the page,
promotion) and a Free Play Smash It by one switch with
Timed Press; Chrome through Playwright at 1280x800 and 760x540 with the real models. Not checked: real switches,
Firefox, a tablet, inside the Hub frame, speech by ear.

Fixed on the way: `world.js` called `fetch` before checking it exists, so a page without it (the jsdom smoke test)
crashed at start instead of falling back to the greybox. The smoke test had not been run since M2.

### Side-step staging (Bryan, 2026-12-03)

Bryan: the side-step read as a turn back, not a side-step; the bodies should move differently relative to each other,
not the animation. The authored pair already says how (`poses.json` duos: after a sidestep the charger stands 0.92 m
BEHIND the dodger, in the `lunge` pose, facing away), but the game played the pose with the charger still in front.
A winning side-step now plays in four steps (`playDodge` in `world.js`, ~2.4 s):

1. The dodger steps aside, away from the camera; the charger leans into its push, drifting toward the camera.
2. The charger rushes past in front of the dodger (`lunge`) and ends up behind them.
3. The dodger turns and shoves their back (`sidestep`); the charger stumbles on, off balance.
4. The charger turns, walks back round in front of the dodger to its own side, and they lock up at the new ring
   position. When the side-step ends the bout the charger stumbles on out of the ring instead, or sits down (a fall).

The passing lanes keep about 1.15 m between centres, so bodies never meet. Wrestlers now carry `fwd`, `dz` and `yaw`
(off the ring line for a moment); all are 0 outside a side-step. Poses are unchanged.

### Positioning review of every exchange (Bryan, 2026-12-03)

After the side-step, every exchange and ending was frozen at its contact moment in Chrome (a hand-driven clock on the
3D world) and checked. Fine as they were: push wins (the authored push pair), push clashes, falls, push-outs.
Fixed in `world.js`:

- **Throw win** played like a push (the loser driven straight back). Now `playThrow` uses the authored pair: the loser
  swings round to the thrower's side (`thrown`, 1.1 m across, 0.65 m out), and the pair pivots about 35 degrees as it
  happens so the thrown wrestler is beside the thrower from ring-side, not in front of them. Then they stagger back to
  the line. Throw Out tosses them on from there; Throw Down sits them down there.
- **Two side-steps** turned both wrestlers half away. Now they circle each other, locked together, a third of a turn
  round the clash point (`circle`, `orbit`); the next circle swings back, so the ring never drifts far round.
- **Two throws** stood apart with hands down. Now they lock up belt to belt (grapple).
- **A side-step that did not land** (beaten or held) showed the after-dodge shove pose turned toward nobody. Now it is
  a short step aside that gets caught.
- **Ring-outs** sank the loser into the clay from the first step (height fell with distance moved). Feet now stay on
  the clay until past its edge, then follow the sloped side. Losers slide 1.25 m out (was 1.9), just past the rope,
  so they stay in frame (they were half off-screen even at 1280 px).

### The side-step tell (Bryan's play test, 2026-12-03)

Bryan: the side-step sometimes looked right and sometimes "does the turn around and the other player doesn't really
move". Cause: the tell. `showTell` played the opponent's move pose, and the `sidestep` pose is the moment AFTER a dodge
(turned round, shoving). So every "shifting their feet" tell held that turned-away pose while the player chose, and if
the player answered with Throw no side-step happened at all. The real models now show that tell by staying in the
clinch and shuffling from foot to foot, glancing aside (`shuffle` in `world.js`). The sidestep pose is only played by
`playDodge`, after a dodge that lands. (The greybox keeps its own stepping side-step tell.)

### The ritual before a bout: a filmed stomp (Bryan, 2026-12-04)

Bryan filmed himself doing a stomp; `Assets/tools/mocap.py --video` reads the body pose from
the clip and `retarget.py` puts it on the standard build, with the leg lift made 40% bigger (Bryan's pick) and one
repetition cut out: `Stomp` in `models/clips.json` (7.4 s at 15 fps: squat, right stomp, left stomp, stand).
`world.ritual()` plays it before every new bout: both wrestlers stand 0.75 back from their lines, turned to the camera
(a sideways leg lift cannot be seen from ring-side when they face each other), the opponent 0.3 s behind, then they
turn and walk in (`Walk_Loop`) while the intro line is spoken. A bout carried on from a save has no ritual. Without
`clips.json`, or with the greybox wrestlers, nothing changes. The clip was made on the standard build and plays on
all three. Bryan also wants the stomp in Stomp Along (M4). Either switch, on the press, skips the ritual (release swallowed, as for the power meter): the stomping stops where it is and they come in over 0.45 s. Unskipped it adds about 9 s to a bout. Open: `clips.json` is 125 KB of plain numbers and is not in the offline list.
