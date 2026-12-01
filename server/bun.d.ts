// Minimal typing for the part of the Bun runtime API the server uses.
declare const Bun: {
  serve(options: {
    port: number
    hostname: string
    fetch: (req: Request) => Response | Promise<Response>
  }): unknown
  file(path: string): Blob & { exists(): Promise<boolean> }
}
