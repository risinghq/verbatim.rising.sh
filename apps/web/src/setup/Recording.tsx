import { useNavigate } from "@solidjs/router";
import type { Me } from "@verbatim/contract";
import { setConsent } from "../data/account";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { firstName, Question } from "./shared";

const partnerName = (me: Me) => firstName(me.partner?.name ?? "your partner");

export function RecordingPage() {
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const save = createTask();
  const partner = () => partnerName(me());

  const answer = (choice: "yes" | "no") => {
    if (choice === me().recordingConsent) {
      navigate("/");
      return;
    }
    void save.run(
      () => setConsent(choice),
      () => {
        reload();
        navigate("/");
      },
    );
  };

  return (
    <Question<"yes" | "no">
      title={`Can Verbatim record your lessons with ${partner()}?`}
      hint={
        <>
          Verbatim records a lesson room only when you and {partner()} have both said yes. {partner()} sees
          your answer, and you can change it in Settings. <a href="/privacy">How recordings are kept</a>
        </>
      }
      missing="Choose whether Verbatim can record your lessons."
      options={[
        { value: "yes", label: "Yes, record our lessons" },
        { value: "no", label: "No, do not record" },
      ]}
      initial={me().recordingConsent ?? undefined}
      task={save}
      onAnswer={answer}
    />
  );
}
