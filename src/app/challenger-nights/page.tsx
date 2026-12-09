import { permanentRedirect } from "next/navigation";

/** The old address: Season 2's one-battle stage is now called the Knockouts. */
export default function ChallengerNightsPage() {
  permanentRedirect("/knockouts");
}
