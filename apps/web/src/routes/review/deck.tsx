import { DeckPage } from "../../study/DeckPanel";

export default function StudentDeckPage() {
  return <DeckPage title="All cards" back={{ href: "/review", label: "Review" }} />;
}
