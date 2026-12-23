import type { Role } from "@verbatim/contract";
import { setRole } from "../data/account";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { Back } from "./Back";
import { SETUP } from "./paths";
import { Question } from "./Question";

export function RolePage() {
  const { reload } = useAccount();
  const save = createTask();
  return (
    <>
      <Back href={SETUP.start} />
      <Question<Role>
        title="Are you the tutor or the student?"
        hint="You cannot change this later."
        missing="Choose tutor or student."
        options={[
          { value: "tutor", label: "Tutor", hint: "You take notes during lessons and grade answers." },
          { value: "student", label: "Student", hint: "You practise and review your own lines." },
        ]}
        task={save}
        onAnswer={(role) => void save.run(() => setRole(role), reload)}
      />
    </>
  );
}
