# Product requirements learned from Tavern

Things the owner asked to be built into the product, from running Tavern's
Season 2 Knockouts (passed on from the Tavern session, Dec 16). Each is
already in the code: ported from the Tavern site in the "port Tavern's
Knockout improvements" change, adapted so it works per venue.

1. **Scores are public and clear.** On the Knockouts section each DJ shows
   their points as a big number by their name (judges' total + 2 per door
   ticket), the judges/door breakdown in small print, the winner highlighted.
2. **A DJ's result card is a scoreboard.** A badge (Through / Saved by the
   judges / Out), both totals big side by side with "vs", the winner lit up,
   judges + door tickets under each, one line explaining the scoring.
3. **No-shows stay in their battle.** The opponent still plays and is scored;
   the no-show gets 0 and is out on publish. Nobody goes straight through.
   The only rearrangements: two DJs whose opponents both didn't show battle
   each other, or a walk-in takes the spot. Brackets show as scheduled.
4. **"Which night?" buttons** on a night's admin pages (check-in, door
   tickets, run the night), so staff can fix a past night. Published nights
   are locked.
5. **A home to-do alert** when a night is over but its results aren't
   published, linking straight to that night.
6. **Staff activity log**: each person by first name with a permanent colour
   (picked the first time they appear, never changes). Automated accounts
   show as "Assistant", never by a product name.
7. **Watch for dropped spaces** in multi-line JSX text with HTML entities or
   bold text: use `{" "}`.

Judges' saves on Knockout nights (up to 3 losers kept in) came with these.
