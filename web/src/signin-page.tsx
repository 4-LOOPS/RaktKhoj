import { useAction } from "./api";
import { canSignIn, signIn, useSignedIn } from "./signin";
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

/** In the public demo, signing in is a choice: hospital staff can try the pages as themselves. */
export function StaffSignInOffer({ staffAt }: { staffAt: string[] | null }) {
  const signedIn = useSignedIn();
  const { busy, error, run } = useAction();
  if (signedIn) {
    return <p className="quiet">{staffAt?.length ? `Signed in for ${staffAt.join(" and ")}.` : "Signed in, but your account is not linked to a hospital yet."} This public demo works the same either way. Sign out when you leave a shared computer.</p>;
  }
  if (!canSignIn) return <p className="quiet">Public demo with invented people, so no sign-in is needed here.</p>;
  return (
    <div className="staff-offer">
      <p className="quiet">Public demo with invented people, so you do not need to sign in. Hospital staff with an account can sign in here.</p>
      <button className="btn" disabled={busy} onClick={() => run(signIn)}>Hospital staff sign in</button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
