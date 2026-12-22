import { createSignal } from "solid-js";
import { deleteAccount } from "../../data/account";
import { useAccount } from "../../lib/account";
import { EXPORT_URL } from "../../lib/api";
import { createTask } from "../../lib/data";
import { ErrorText, PageHeader } from "../../ui";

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
    <section class="panel stack-sm">
      <h2>Your data</h2>
      <p class="muted">
        One JSON file with your lessons, their agendas, transcripts and notes, your review cards and your
        takes. Recordings stay on the site to play.
      </p>
      <div>
        <a href={EXPORT_URL} class="button" download>
          Download your data
        </a>
      </div>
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
    <section class="panel stack-sm danger-zone">
      <h2>Delete account</h2>
      <p class="muted">
        This deletes your account now and cannot be undone. Your review cards, retries, practice takes and
        model recordings go with it.
        {me().partner || me().hasLessons
          ? ` Lessons you had with a partner stay with them, with your name shown as “Former ${me().role ?? "member"}”. Download your data first if you want a copy.`
          : ""}
      </p>
      <form class="stack-sm" onSubmit={submit}>
        <label class="field">
          <span>Type {me().email} to confirm</span>
          <input
            class="input"
            type="email"
            value={typed()}
            autocomplete="off"
            spellcheck="false"
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
        </label>
        <ErrorText>{deleting.error()}</ErrorText>
        <div class="row">
          <button type="submit" class="button danger" disabled={deleting.busy() || !matches()}>
            Delete my account
          </button>
        </div>
      </form>
    </section>
  );
}
