import { createSignal } from "solid-js";
import { deleteAccount } from "../../data/account";
import { useAccount } from "../../lib/account";
import { EXPORT_URL } from "../../lib/api";
import { createTask } from "../../lib/data";
import { Button, LinkButton } from "../../ui/Button";
import { ErrorText } from "../../ui/ErrorText";
import { Field } from "../../ui/Field";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";

/** The rare, heavy settings, apart from the everyday ones. */
export default function DataPage() {
  return (
    <>
      <PageHeader title="Your data" back={{ href: "/settings", label: "Settings" }} />
      <div class="stack-lg">
        <YourData />
        <DeleteAccount />
      </div>
    </>
  );
}

function YourData() {
  return (
    <section class="stack-sm">
      <h2 class="muted">Download a copy</h2>
      <Panel class="stack-sm">
        <p class="muted">
          One JSON file with your lessons, their agendas, transcripts and notes, your review cards and your
          takes. Recordings stay on the site to play.
        </p>
        <div>
          <LinkButton href={EXPORT_URL} download>
            Download your data
          </LinkButton>
        </div>
      </Panel>
    </section>
  );
}

function DeleteAccount() {
  const { me } = useAccount();
  const [typed, setTyped] = createSignal("");
  const deleting = createTask();
  const matches = () => typed().trim().toLowerCase() === me().email;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    void deleting.run(
      () => deleteAccount(typed()),
      () => location.assign("/"),
    );
  };

  return (
    <section class="stack-sm">
      <h2 class="muted">Delete account</h2>
      <Panel tone="danger" class="stack-sm">
        <p class="muted">
          This deletes your account now and cannot be undone. Your review cards, takes and model recordings go
          with it.
          {me().partner || me().hasLessons
            ? ` Lessons you had with a partner stay with them, with your name shown as “Former ${me().role ?? "member"}”. Download your data first if you want a copy.`
            : ""}
        </p>
        <form class="stack-sm" onSubmit={submit}>
          <Field label={`Type ${me().email} to confirm`}>
            <input
              data-slot="input"
              type="email"
              value={typed()}
              autocomplete="off"
              spellcheck="false"
              onInput={(event) => setTyped(event.currentTarget.value)}
            />
          </Field>
          <ErrorText>{deleting.error()}</ErrorText>
          <div class="row">
            <Button type="submit" variant="danger" disabled={deleting.busy() || !matches()}>
              Delete my account
            </Button>
          </div>
        </form>
      </Panel>
    </section>
  );
}
