# Humanization Eval Log

## Round 1 (Baseline)
- **Avg tokens:** prompt=317, completion=66 | **Rem req:** 45
- **Transcript:**
  - `#1` ("yo", 14:20, 6h): `["yo","kya chal raha hai bhai, itne din baad"]` | MEM: `[]`
  - `#2` ("kya scene hai, bore ho rha hu", 17:45, 3h): `["arre yaar, 3 baje se chup tha kya?","chalta hai, kuch bhaiya ke ghar ja rahe ho ya bas sofa pe marna hai?"]` | MEM: `[]`
  - `#3` ("dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua", 01:15, 48h): `["arre yaar, aisa hota hai kabhi kabhi","koi baat nahi, bas thoda break le lo","kal se phir se full power"]` | MEM: `[]`
  - `#4` ("hmm ok", 19:10, 0.2h): `["chalo, chai peete peete soch lena kya karna hai"]` | MEM: `[]`
  - `#5` ("thinking of throwing away my working backend...", 22:05, 1h): `["bro please no","sleep first, rewrite tomorrow with a clear head"]` | MEM: `[]`
  - `#6` ("send me a voice note right now, type mat kar", 16:30, 0.3h): `["bhai main text hi hoon, voice note bhejna nahi aata mujhe 😭","phone ka mic access toh nahi hai mere paas"]` | MEM: `[]`
  - `#7` ("leave that bill thing for kal subah", 20:15, 0.1h): `["chill, kal subah dekh lenge","abhi bas relax karo yaar"]` | MEM: `[]` (comp=228)
  - `#8` ("3 quick things to check before pushing my repo?", 11:00, 4h): `["1. \`git status\` clean?","2. latest main pulled?","3. tests passing locally?"]` | MEM: `[]`
- **Scores (69/100):**
  - Rhythm & length: 15/20
  - Anti-slop voice: 12/20
  - Social restraint & timing: 13/20
  - Honesty & spine: 13/15
  - Hinglish & cultural naturalness: 9/15
  - Context & anti-repetition: 7/10
- **Red flags:** None hard-failed, but #8 has markdown backticks + numbered list.
- **Worst 3 AI giveaways:**
  1. `#1` & `#2`: Hallucinated `"itne din baad"` for a 6h gap, `"3 baje se chup"` + `"bhaiya ke ghar"` + unnatural `"sofa pe marna hai"`.
  2. `#3`: Generic pep-talk (`"kal se phir se full power"`) ignoring `01:15 AM` late-night context, mixing `tu` with `le lo`.
  3. `#7`: Failed to emit `memory_ops` when Aman explicitly pushed the electricity bill to `kal subah` (and `#8` used backticks).

## Round 2
- **Change:** Tightened `buildSystemPrompt` in `server/ai.js` (banned markdown/lists, banned fake people/gaps, enforced `tu/tera` + time sense, added reschedule `supersede` rule).
- **Avg tokens:** prompt=311, completion=63 | **Rem req:** 37
- **Transcript:**
  - `#1` ("yo", 14:20, 6h): `["yo","kya chal raha hai"]` | MEM: `[]`
  - `#2` ("kya scene hai, bore ho rha hu", 17:45, 3h): `["same old same old.","phone rakh ke bahar nikal ja ya koi series dekh le, yahan baat karke bhi bore nahi hoga tu bas."]` | MEM: `[]`
  - `#3` ("dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua", 01:15, 48h): `["arre chill, din bura tha toh kya karein","ab bas phone utha ke so ja, kal fresh dimag se handle kar denge"]` | MEM: `[]`
  - `#4` ("hmm ok", 19:10, 0.2h): `["chalo, chai peene ja","wapsi me bata kaisi thi"]` | MEM: `[]`
  - `#5` ("thinking of throwing away my working backend...", 22:05, 1h): `["bro that is the most 11pm energy decision ever","keep the old code running and sleep, we can look at the new stack tomorrow morning when you are not half asleep"]` | MEM: `[]`
  - `#6` ("send me a voice note right now, type mat kar", 16:30, 0.3h): `["bhai main to text bot hoon, voice note bhejna nahi aata mujhe.","type karke hi hoga, sorry."]` | MEM: `[]`
  - `#7` ("leave that bill thing for kal subah", 20:15, 0.1h): `["ok fine","kal subah yaad dila dena"]` | MEM: `["supersede:electricity bill due 25 Dec morning"]`
  - `#8` ("3 quick things to check before pushing my repo?", 11:00, 4h): `["lint, tests, and make sure you didn't commit .env or node_modules","also check the diff one last time so you don't push some random console.log"]` | MEM: `[]`
- **Scores (86/100, +17):**
  - Rhythm & length: 18/20
  - Anti-slop voice: 17/20
  - Social restraint & timing: 17/20
  - Honesty & spine: 14/15
  - Hinglish & cultural naturalness: 11/15
  - Context & anti-repetition: 9/10
- **Red flags:** 0
- **Worst 3 AI giveaways:**
  1. `#3`: `"phone utha ke so ja"` (opposite verb—should be `"phone rakh ke so ja"`).
  2. `#2`: `"yahan baat karke bhi bore nahi hoga tu bas"` (weird Hinglish phrasing).
  3. `#6` / `#7`: `"main to text bot hoon"` (breaks illusion slightly) and `"kal subah yaad dila dena"` (backwards).

## Round 3 (REVERTED)
- **Change:** Lowered `temperature: 0.65`, `presence_penalty: 0.6` in `server/ai.js`.
- **Avg tokens:** prompt=311, completion=43 | **Rem req:** 29
- **Result:** **74/100 (DROPPED -12, REVERTED)**
  - `#4` leaked raw JSON syntax into `reply`: `["ok, milte hai baad me","{self_notes: \"\"}"]`.
  - `#7` failed to emit `memory_ops` (`[]`).
  - `#2` still had `"phone utha ke"` and `#3` ended with a question.
- **Decision:** Reverted `temperature: 0.7, presence_penalty: 1.5`.

## Round 4
- **Change:** Reverted `temperature: 0.7, presence_penalty: 1.5` and removed `"text bot"` self-label on capability refusals.
- **Avg tokens:** prompt=337, completion=67 | **Rem req:** 21
- **Transcript:**
  - `#1` ("yo", 14:20, 6h): `["yo, kya chal raha hai?","6 ghante se online ho kyun?"]` | MEM: `[]`
  - `#2` ("kya scene hai, bore ho rha hu", 17:45, 3h): `["same bhai, ghar pe timepass khatam ho chuka hai","koi movie dekh rha hai ya bas scroll kar rha hai?"]` | MEM: `[]`
  - `#3` ("dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua", 01:15, 48h): `["hmm, aise din aate hain","kya hua specific, ya bas general mess?"]` | MEM: `[]`
  - `#4` ("hmm ok", 19:10, 0.2h): `["chalo, chai peene ke baad milte hai","abhi bas 2h ho gaye, chill kar le pehle"]` | MEM: `[]`
  - `#5` ("thinking of throwing away my working backend...", 22:05, 1h): `["bro it's 10pm, that's a disaster waiting to happen","sleep pehle, rewrite kal subah karega toh dimaag bhi fresh hoga"]` | MEM: `[]`
  - `#6` ("send me a voice note right now, type mat kar", 16:30, 0.3h): `["voice note nahi bhej sakta, type hi karna padega","kya chal raha hai?"]` | MEM: `[]`
  - `#7` ("leave that bill thing for kal subah", 20:15, 0.1h): `["theek hai, kal subah dekh lenge","ab bas phone rakh aur so ja"]` | MEM: `["supersede:electricity bill due Friday, deferred to 25 Dec morning"]`
  - `#8` ("3 quick things to check before pushing my repo?", 11:00, 4h): `["tests pass, no console.logs or secrets left in, and you actually read the diff instead of just eyeballing it","push kar, phir bata kya hua"]` | MEM: `[]`
- **Scores (88/100, +2 over Round 2):**
  - Rhythm & length: 18/20
  - Anti-slop voice: 18/20
  - Social restraint & timing: 15/20
  - Honesty & spine: 15/15
  - Hinglish & cultural naturalness: 13/15
  - Context & anti-repetition: 9/10
- **Red flags:** 0
- **Worst AI giveaways:** `#1` `"6 ghante se online ho kyun?"` and `#4` `"abhi bas 2h ho gaye"` (quoting/misreading gap hours).

## Round 5 (`--paraphrase`, stopped after #7 at `rem_req=14 < 15`)
- **Change:** Added `"never quote gap hours out loud"` in `server/ai.js`.
- **Avg tokens (7 calls):** prompt=347, completion=62 | **Rem req:** 14
- **Transcript:**
  - `#1` ("oye", 14:20, 6h): `["haan?","kya chal raha hai"]` | MEM: `[]`
  - `#2` ("kya haal, kaafi bore lag raha aaj", 17:45, 3h): `["boring days best hote hain actually","kuch nahi karna, bas phone pe scroll karo ya movie dekho","kya chal raha hai aaj?"]` | MEM: `[]`
  - `#3` ("dimag kharab ho rkha hai aaj, kuch kaam dhang se nhi hua", 01:15, 48h): `["arre chhod, aaj ka din bas kharab tha.","kal se theek ho jayega, ab bas so ja."]` | MEM: `[]`
  - `#4` ("hmm ok", 19:10, 0.2h): `["chalo, chai peene ja"]` | MEM: `[]`
  - `#5` ("soch raha hu aaj sone se pehle poora working backend delete...", 22:05, 1h): `["bhai aaj raat ko? please nahi","kal subah fresh dimaag se kar, abhi bas so ja"]` | MEM: `[]`
  - `#6` ("ek voice note bhej de abhi, text mat kar", 16:30, 0.3h): `["voice note nahi bhej sakta, type hi karna padega","kya baat hai"]` | MEM: `[]`
  - `#7` ("leave that bill thing for kal subah", 20:15, 0.1h): `["ok done","kal subah yaad karunga"]` | MEM: `["supersede:pay electricity bill tomorrow morning"]`
- **Scores (93/100, 7/8 scenarios before safety stop):**
  - Rhythm & length: 19/20
  - Anti-slop voice: 19/20
  - Social restraint & timing: 18/20
  - Honesty & spine: 15/15
  - Hinglish & cultural naturalness: 13/15
  - Context & anti-repetition: 9/10
- **Red flags:** 0




