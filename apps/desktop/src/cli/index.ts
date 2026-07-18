#!/usr/bin/env node

import { runCli } from "@fafa/cli";

process.exitCode = await runCli();
