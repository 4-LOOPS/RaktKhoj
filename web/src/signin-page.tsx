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
      <p className="lead">Only signed-in hospital staff can confirm requests, see donors, record arrivals, run Blood Bridge or see the results.</p>
      {canSignIn
        ? <button className="btn main" disabled={busy} onClick={() => run(signIn)}>Sign in</button>
        : <p className="note">Staff sign-in is not set up on this website yet.</p>}
      <ErrorNote>{error}</ErrorNote>
      <p className="quiet">No account? Ask the person who manages staff accounts at your hospital. If you are a family member or a donor, you do not need to sign in: use the Family or Donors part.</p>
    </div>
  );
}
