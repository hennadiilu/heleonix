import { Service } from "@heleonix/hx-core"

/** Keeps who is using the sandbox for the run of the application. */
export class SessionService extends Service {
  private user = "guest"

  public getUser(): string {
    return this.user
  }

  /** Signs a user in, taking a moment as a request to a server would. */
  public async signIn(user: string): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 500))

    this.user = user
  }
}
