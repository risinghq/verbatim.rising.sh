import { createSignal, Show } from "solid-js";
import { Input } from "@risinghq/ui/solid/field";
import { acceptInvite } from "../data/account";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { Back } from "./Back";
import { SETUP } from "./paths";
import styles from "./CodePage.module.css";

const CODE_LENGTH = 6;

export function CodePage() {
  const { me, reload } = useAccount();
  const [code, setCode] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);
  const pair = createTask();
  const entered = () => code().trim();

  return (
    <>
      <Back href={me().role ? SETUP.invite : SETUP.start} />
      <form
        class="stack-lg"
        novalidate
        onSubmit={(event) => {
          event.preventDefault();
          if (entered().length === CODE_LENGTH) void pair.run(() => acceptInvite(entered()), reload);
          else setInvalid(true);
        }}
      >
        <div class="stack-sm">
          <h1>
            <label for="invite-code">Enter your invite code</label>
          </h1>
          <p class="muted" id="invite-code-hint">
            It has six letters and numbers. Your partner finds it on their Verbatim page.
          </p>
          <Show when={invalid() && entered().length !== CODE_LENGTH}>
            <ErrorText>Enter all six letters and numbers of the code.</ErrorText>
          </Show>
          <Input
            id="invite-code"
            class={styles.code}
            value={code()}
            onInput={(event) => setCode(event.currentTarget.value.toUpperCase())}
            maxlength={CODE_LENGTH + 2}
            aria-describedby="invite-code-hint"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
          />
        </div>
        <ErrorText>{pair.error()}</ErrorText>
        <div>
          <Button type="submit" variant="primary" size="large" disabled={pair.busy()}>
            Pair
          </Button>
        </div>
      </form>
    </>
  );
}
