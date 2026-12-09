# Event imports

One-off scripts that load a whole event (players, teams, groups, schedule) from
an organiser's draw sheets. Each runs once in **Supabase → SQL Editor**, after
`supabase db push`.

## Deccan Padel Cup 2.0 — `dpc_2_0.sql`

1. The host signs in to the website once with their Gmail (so the account exists),
   and the admin has granted that Gmail host access (Admin → Hosts).
2. Open `dpc_2_0.sql`, set at the top: `host_email`, `event_date`, `first_match`
   (start time) and `slot_minutes` (time per match on a court).
3. Paste the whole file into the SQL Editor and run it. The last line of the output
   says how many teams and matches were loaded and when the last group slot starts.

What it creates:

| Category (website name) | Teams | Groups | Knockout |
|---|---|---|---|
| Mixed Intermediate (Mixed Doubles) | 6 | A, B of 3 | SF A1×B2, B1×A2 → Final |
| Advanced (open) | 12 | A–D of 3 | QF A1×C2, A2×C1, B1×D2, B2×D1 → SF → Final |
| Intermediate (open) | 16 | A–D of 4 | same as Advanced |
| Beginner (open) | 10 | A, B of 5 | SF A1×B2, B1×A2 → Final |

Scoring (from the booklet): group matches one set to 6 with a tie-break at 5-5
(recorded 6-5); quarter- and semi-finals one set to 7, tie-break at 6-6; finals one
set to 8, tie-break at 7-7. Group ranking: wins (2 points each), then head-to-head,
then game difference.

Players who appear in more than one category are one person in PULSE (one rating):
Krishna Teja, Yashwanth, Rahat Achanta (= "Rahat" in Mixed), Vishnu Pullela
(= "Vishnu" in Mixed), Sai Teja, Prithvi (Mixed and Intermediate), Showrya, Fujju,
Vijay Aakash, Abhishek K (= "Abhishek" in Advanced), Deepak Arora.
Kept separate: Vishnu and Raju in Beginners, Raju in Intermediate, Chinthala Raju,
Ajay Pruthvi, M Prudhvi, Nikhil Indukuri, Nikhil A. If any of these guesses is wrong,
Admin → Players → merge (or edit the name) after the event; ratings recompute.

On the day, in the website (Host → Deccan Padel Cup 2.0):

* "Raju & Partner": Entrants → Intermediate → Replace "Raju's partner (TBC)" with the
  real player (search, or type the name to add them).
* Overview → Scorers → **By court**: one volunteer Gmail for Court 1, one for Court 2.
* Press **Live** when play starts. Scoring opens for volunteers then.
* Quarter-finals, semi-finals and finals appear by themselves as groups finish, on the
  court with fewer matches waiting; move one with the court dropdown in "All matches".
