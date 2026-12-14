import { Action } from "@heleonix/hx-core"
import { SessionService } from "./SessionService"

interface SignInParams {
  /** Name to sign in with (input). */
  readonly user: string
  /** Set while the sign-in runs. */
  signingIn: boolean
  /** Receives the signed-in user and every name signed in with so far. */
  session: { user: string; names: string[] }
}

/** Signs a user in through the session service. */
export class SignInAction extends Action<SignInParams> {
  public static readonly hxName = "SignIn"

  public async execute(params: SignInParams): Promise<void> {
    const sessions = this.context.services.get(SessionService)

    params.signingIn = true

    await sessions.signIn(params.user || "guest")

    params.session ??= { user: "", names: [] }
    params.session.user = sessions.getUser()
    params.session.names.push(params.session.user)
    params.signingIn = false
  }
}
