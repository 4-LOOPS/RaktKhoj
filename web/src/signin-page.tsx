import { useAction } from "./api";
import { canSignIn, signIn } from "./signin";
import { Masthead, ErrorNote } from "./ui";

export function SignIn() {
  const { busy, error, run } = useAction();
  return (
    <div className="page narrow">
      <Masthead hospital>
        <h1>Hospital staff sign-in</h1>
      </Masthead>
      <p className="lead">This request can message real people, so only hospital staff can confirm it, record arrivals or see donors.</p>
      {canSignIn
        ? <button className="btn main" disabled={busy} onClick={() => run(signIn)}>Sign in</button>
        : <p className="note">Staff sign-in is not set up on this website yet.</p>}
      <ErrorNote>{error}</ErrorNote>
      <p className="quiet">No account? Ask the person who manages staff accounts at your hospital. If you are a family member, the hospital does this step for you.</p>
    </div>
  );
}
