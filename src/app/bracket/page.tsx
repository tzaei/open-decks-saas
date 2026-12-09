import { permanentRedirect } from "next/navigation";

/** The old bracket page: Season 2 has the Knockouts instead. */
export default function BracketPage() {
  permanentRedirect("/knockouts");
}
