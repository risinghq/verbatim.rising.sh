import { DocumentColumn, DocumentShell } from "../ui/DocumentShell";
import styles from "./privacy.module.css";

const CONTACT = "david@rising.sh";

const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

/**
 * Each claim here describes what the worker or the lesson room does. Change this
 * page in the same change that alters what Verbatim collects, keeps or sends.
 */
export default function PrivacyPage() {
  return (
    <DocumentShell>
      <main>
        <DocumentColumn wide>
          <article class={styles.document}>
            <h1>Privacy policy</h1>
            <p class="muted">Updated 22 December 2026</p>

            <p>
              Verbatim, at verbatim.rising.sh, records or transcribes English lessons so a tutor and a student
              can review them together. rising.sh runs it. Questions go to <Mail />.
            </p>

            <h2>Signing in</h2>
            <ul>
              <li>
                You sign in with Google. Verbatim asks for <code>openid</code>, <code>email</code> and{" "}
                <code>profile</code>.
              </li>
              <li>
                It keeps your email address, the name on your Google account and the address of your Google
                photo. You can change the name in Settings. It keeps no Google token.
              </li>
              <li>A signed cookie keeps you signed in for 30 days, or until you sign out.</li>
              <li>
                A guest who opens a tutor's link needs no account. Verbatim keeps the name they type and the
                time they joined. Their browser tab keeps a pass to the lesson until the tab is closed.
              </li>
            </ul>

            <h2>What a lesson keeps</h2>
            <p>
              A tutor and a student pair up with an invite code. Every lesson room is recorded. The first time
              you open the room, Verbatim says so before you enter, and entering is your agreement. A guest
              sees this every time, before joining. The room shows a REC mark while you are in it. To stop
              being recorded, leave the room and do not enter it again.
            </p>
            <p>
              A lesson can also be held in Google Meet or Zoom. In Meet, a notes bot joins the call as a
              participant and listens. In Zoom, the tutor's browser listens, and nothing in the call shows it,
              so the tutor tells you. Verbatim turns what it hears into a transcript and does not keep the
              audio or the video of these calls.
            </p>
            <ul>
              <li>
                The audio of the lesson room, one file for each person. Video is shown to the people in the
                room and never kept.
              </li>
              <li>The transcript of that audio, each line with the name of the person who said it.</li>
              <li>The notes the tutor writes on the lesson, and the interview questions and scores.</li>
              <li>
                When the tutor analyses a lesson, the words WhisperX heard in its recording, each with its
                time and how sure the model was.
              </li>
              <li>A recording the author of a note makes of how its words should sound.</li>
              <li>The takes the student records to practise a line, and their pronunciation scores.</li>
              <li>
                The takes either of you records to practise a topic or reading of a lesson plan, and the
                scores of reading takes.
              </li>
            </ul>
            <p>
              Only the tutor and the student of a pair can open its lessons, recordings and notes. A guest
              sees only the call and the question being answered.
            </p>

            <h2>Services that handle your data</h2>
            <ul>
              <li>Cloudflare hosts Verbatim and stores its database and recordings.</li>
              <li>
                Cloudflare RealtimeKit runs the lesson room. It carries your camera and microphone to the
                others in the room, and records the audio while the lesson runs. It gets the name Verbatim
                shows for you.
              </li>
              <li>Cloudflare Workers AI transcribes each person's audio with Whisper.</li>
              <li>
                When the tutor asks for an analysis of a lesson, Replicate transcribes its recording with
                WhisperX. Replicate fetches the audio through a link that works only while that analysis runs.
              </li>
              <li>
                To score a practice take, Verbatim sends the take and the words it reads to our own scorer,
                which runs on Modal and keeps neither.
              </li>
              <li>Neither Replicate nor Modal gets your name or email address.</li>
            </ul>
            <p>Verbatim shows no ads, sells no data and runs no analytics.</p>

            <h2>Deleting your data</h2>
            <ul>
              <li>
                Deleting a note, a practice take or a question removes it at once, with its recordings. A
                lesson recording that is replaced is deleted, with the words heard in it.
              </li>
              <li>
                Settings downloads everything you wrote and studied as one file: your lessons with their
                transcripts, notes and plans, your cards and your practice scores. Recordings are not in the
                file.
              </li>
              <li>
                Leaving your partner keeps your past lessons for both of you to read. Nobody can change them
                after that. Lessons you planned and did not hold are deleted, with their practice takes.
              </li>
              <li>
                Deleting your account in Settings happens at once. It removes your name, email address, Google
                photo, cards and takes. A lesson you shared stays with your partner, with its transcript,
                notes and recording, and shows you as “Former tutor” or “Former student”. When both people of
                a lesson have deleted their accounts, the lesson is deleted.
              </li>
              <li>
                A guest's name, words and recording stay with the lesson and are deleted with it. A guest who
                wants them removed sooner can write to <Mail />.
              </li>
              <li>
                Write to <Mail /> with any other request about your data.
              </li>
            </ul>
          </article>
        </DocumentColumn>
      </main>
    </DocumentShell>
  );
}
