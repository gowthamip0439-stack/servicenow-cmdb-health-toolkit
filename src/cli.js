#!/usr/bin/env node
'use strict';

/**
 * Usage:
 *   node src/cli.js --cis data/sample_cis.json --rels data/sample_relationships.json [--stale-days 30] [--format md|json] [--out report.md]
 */
const fs = require('fs');
const path = require('path');
const { runHealthCheck, toMarkdown } = require('./healthChecker');

function parseArgs(argv) {
  const args = { format: 'md', staleDays: 30 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      return argv[++i];
    };
    if (a === '--cis') args.cis = next();
    else if (a === '--rels') args.rels = next();
    else if (a === '--stale-days') args.staleDays = Number(next());
    else if (a === '--format') args.format = next();
    else if (a === '--out') args.out = next();
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  } catch (err) {
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    if (args.help || !args.cis || !args.rels) {
      console.log('Usage: node src/cli.js --cis <file> --rels <file> [--stale-days N] [--format md|json] [--out file]');
      process.exit(args.help ? 0 : 1);
    }
    if (!Number.isFinite(args.staleDays) || args.staleDays <= 0) throw new Error('--stale-days must be a positive number');
    const report = runHealthCheck(
      { cis: readJson(args.cis), relationships: readJson(args.rels) },
      { staleAfterDays: args.staleDays }
    );
    const output = args.format === 'json' ? JSON.stringify(report, null, 2) + '\n' : toMarkdown(report);
    if (args.out) {
      fs.writeFileSync(args.out, output);
      console.error(`[cmdb-health] wrote ${args.out} (score ${report.overallScore}, ${report.findingCount} findings)`);
    } else {
      process.stdout.write(output);
    }
  } catch (err) {
    console.error(`[cmdb-health] ERROR: ${err.message}`);
    process.exit(2);
  }
}

if (require.main === module) main();

module.exports = { parseArgs };
