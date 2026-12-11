import { createInterface } from "node:readline/promises";
import { type Diagnostic, FaFaError } from "@fafa/domain";
import { CommanderError } from "commander";

export interface CliIo {
  stdout(message: string): void;
  stderr(message: string): void;
  readStdin(): Promise<string>;
  confirm?(prompt: string): Promise<boolean>;
}

export const defaultIo: CliIo = {
  stdout: (message) => process.stdout.write(message),
  stderr: (message) => process.stderr.write(message),
  readStdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString("utf8");
  },
  confirm: async (prompt: string) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
      const answer = (await rl.question(prompt)).trim().toLowerCase();
      return answer === "y" || answer === "yes";
    } finally {
      rl.close();
    }
  },
};

export function line(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function isDisplayExit(error: CommanderError): boolean {
  return error.code === "commander.helpDisplayed" || error.code === "commander.version";
}

export function exitCode(error: unknown): number {
  if (error instanceof CommanderError) return isDisplayExit(error) ? 0 : 2;
  if (!(error instanceof FaFaError)) return 1;
  if (error.code === "CHECK_FAILED" || error.code === "ASSET_INVALID" || error.code === "STALE_BUILD") {
    return 3;
  }
  if (error.code === "CREDENTIAL_MISSING") return 4;
  if (error.code === "WECHAT_API_ERROR" || error.code === "DELIVERY_FAILED") return 5;
  if (error.code === "BROWSER_INSTALL_FAILED" || error.code === "EXPORT_FAILED") return 1;
  return 2;
}

function errorCode(error: unknown): string {
  if (error instanceof FaFaError) return error.code;
  if (error instanceof CommanderError) return "CLI_USAGE";
  return "INTERNAL_ERROR";
}

export function emitDiagnostics(io: CliIo, diagnostics: Diagnostic[]): void {
  for (const diagnostic of diagnostics) {
    const position = diagnostic.location
      ? ` ${diagnostic.location.file}${diagnostic.location.line ? `:${diagnostic.location.line}` : ""}`
      : "";
    io.stderr(
      line(`${diagnostic.severity.toUpperCase()} ${diagnostic.code}${position}: ${diagnostic.message}`),
    );
  }
}

export function success(io: CliIo, json: boolean, command: string, data: unknown, human: string): void {
  io.stdout(json ? line(JSON.stringify({ ok: true, command, data })) : line(human));
}

export function failure(io: CliIo, json: boolean, error: unknown, code: number): void {
  if (error instanceof CommanderError && isDisplayExit(error)) {
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (json) {
    io.stdout(
      line(
        JSON.stringify({
          ok: false,
          error: {
            code: errorCode(error),
            message,
            exitCode: code,
            ...(error instanceof FaFaError && error.details ? { details: error.details } : {}),
          },
        }),
      ),
    );
  }
  io.stderr(line(`${errorCode(error)}: ${message}`));
}
