import { deck as loadDeck } from "../../data/study";
import { useAccount } from "../../lib/account";
import { createRead } from "../../lib/data";
import { AnkiPanel } from "../../study/AnkiPanel";
import { PageHeader } from "../../ui/PageHeader";
import { Ready } from "../../ui/Ready";

export default function AnkiPage() {
  const { me } = useAccount();
  const deck = createRead(() => loadDeck());
  // The tutor's Review page is the deck itself.
  const back = () =>
    me().role === "tutor"
      ? { href: "/review", label: "Review" }
      : { href: "/review/deck", label: "all cards" };
  return (
    <>
      <PageHeader title="Export to Anki" back={back()} />
      <Ready>
        <AnkiPanel deck={deck()} />
      </Ready>
    </>
  );
}
