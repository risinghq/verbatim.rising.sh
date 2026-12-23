import { Errored, Loading } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { acceptInvite, previewInvite } from "../data/account";
import { useAccount } from "../lib/account";
import { errorMessage } from "../lib/api";
import { createRead, createTask } from "../lib/data";
import { firstName } from "../lib/format";
import { clearInvite } from "../lib/invite";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { SETUP } from "./paths";

export function AcceptPage(props: { code: string }) {
  const { reload } = useAccount();
  const navigate = useNavigate();
  const preview = createRead(() => previewInvite(props.code));
  const name = () => firstName(preview().inviter.name);
  const accept = createTask();

  const skip = () => {
    clearInvite();
    navigate(SETUP.start, { replace: true });
  };
  const pair = () =>
    accept.run(
      () => acceptInvite(props.code),
      () => {
        navigate("/", { replace: true });
        reload();
        clearInvite();
      },
    );

  return (
    <Errored
      fallback={(cause) => (
        <>
          <div class="stack-sm">
            <h1>This invite did not open</h1>
            <ErrorText>{errorMessage(cause())}</ErrorText>
          </div>
          <div>
            <Button onClick={skip}>Continue without the invite</Button>
          </div>
        </>
      )}
    >
      <Loading fallback={<p class="muted">Loading…</p>}>
        <div class="stack-sm">
          <h1>Pair with {name()}?</h1>
          <p class="muted">
            {preview().inviter.name} invited you to Verbatim as their {preview().role}. You will both see the
            lessons you record together, and nobody else will.
          </p>
        </div>
        <ErrorText>{accept.error()}</ErrorText>
        <div class="row wrap">
          <Button variant="primary" size="large" disabled={accept.busy()} onClick={() => void pair()}>
            Pair with {name()}
          </Button>
          <Button variant="quiet" size="large" disabled={accept.busy()} onClick={skip}>
            Not now
          </Button>
        </div>
      </Loading>
    </Errored>
  );
}
