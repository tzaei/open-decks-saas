/**
 * The one consent a voter can give, word for word.
 *
 * `voters.marketing_opt_in = true` means exactly this and nothing more: the
 * voter ticked the box on the email step (unticked by default) or tapped
 * "Remind me to vote tomorrow" after voting, under the note below. It covers
 * the daily voter reminder (voter-reminders.ts) and OPEN DECKS & Warehouse
 * news (the `voter_reminders` audience). The unsubscribe link turns it off.
 *
 * Kept here, not inline in the dialog, so the box, the button and the docs
 * say the same thing. Change the wording and you change what people agreed
 * to: the flag then means the new words only for people who tick it after.
 */
export const CONSENT_LEAD = "Yes, email me:";
export const CONSENT_REST =
  "a reminder each day voting is open, plus news and events from OPEN DECKS and The Warehouse. Unsubscribe anytime.";
export const CONSENT_TEXT = `${CONSENT_LEAD} ${CONSENT_REST}`;

/** The after-vote button, and the line under it. */
export const REMIND_BUTTON = "Remind me to vote tomorrow";
export const REMIND_BUTTON_NOTE = "Also sends OPEN DECKS & Warehouse news. Unsubscribe anytime.";
