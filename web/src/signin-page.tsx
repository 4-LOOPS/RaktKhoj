import { useAction } from "./api";
import { canSignIn, signIn, staff } from "./signin";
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
        ? <>
          <button className="btn main" disabled={busy} onClick={() => run(signIn)}>Sign in</button>
          <button className="btn" disabled={busy} onClick={() => run(() => staff.signIn("#/hospital-desk", true))}>Create a staff account</button>
        </>
        : <p className="note">Staff sign-in is not set up on this website yet.</p>}
      <ErrorNote>{error}</ErrorNote>
      <p className="quiet">A new account opens nothing by itself. After you create it, you ask to join your hospital, and the Rakt Radar team checks with the hospital before giving access. Family members and donors don't need a staff account.</p>
    </div>
  );
}
