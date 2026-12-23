import { useNavigate } from "@solidjs/router";
import { SETUP } from "./paths";
import { Question } from "./Question";

/** Someone with a code takes the role opposite its owner, so only the inviter is asked for one. */
export function StartPage() {
  const navigate = useNavigate();
  return (
    <Question
      title="Has your tutor or student sent you an invite code?"
      missing="Choose whether you have an invite code."
      options={[
        { value: "code", label: "Yes, I have a code" },
        { value: "invite", label: "No, I will invite them" },
      ]}
      onAnswer={(answer) => navigate(answer === "code" ? SETUP.code : SETUP.role)}
    />
  );
}
