#!/usr/bin/env node
/**
 * CoinSight — Statement Parser Developer CLI
 *
 * Usage:
 *   node scripts/parse-statement.mjs <file> [--bank hdfc] [--debug] [--validate] [--output json|table]
 *
 * Security: Never accepts a password as a CLI argument (avoids shell history leaks).
 * If a file is password-protected, prompts securely on TTY with masked input.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { parseStatementEngine } from '../frontend/js/statement-parser/core/engine.js';
import { ERROR_CODES } from '../frontend/js/statement-parser/core/exceptions.js';
import { formatINR } from '../frontend/js/statement-parser/core/money.js';

function parseArgs(argv) {
  const args = { file: null, bank: null, debug: false, validate: false, output: 'table' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--bank' && argv[i + 1]) {
      args.bank = argv[++i];
    } else if (a === '--debug') {
      args.debug = true;
    } else if (a === '--validate') {
      args.validate = true;
    } else if (a === '--output' && argv[i + 1]) {
      args.output = argv[++i];
    } else if (!a.startsWith('-') && !args.file) {
      args.file = a;
    }
  }
  return args;
}

function promptHiddenPassword(promptText) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      resolve('');
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    process.stdout.write(promptText);
    const stdin = process.stdin;
    const onData = (char) => {
      const s = char.toString('utf8');
      if (s === '\n' || s === '\r' || s === '\u0004') {
        stdin.removeListener('data', onData);
      } else {
        process.stdout.write('\x1B[2K\x1B[200D' + promptText + '*'.repeat(rl.line.length));
      }
    };
    stdin.on('data', onData);
    rl.question('', (answer) => {
      stdin.removeListener('data', onData);
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.file) {
    console.error('Usage: node scripts/parse-statement.mjs <file> [--bank hdfc] [--debug] [--validate] [--output json|table]');
    process.exit(1);
  }

  const filePath = path.resolve(args.file);
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
  }

  const bytes = new Uint8Array(fs.readFileSync(filePath));
  const filename = path.basename(filePath);

  let password = '';
  let result;

  while (true) {
    try {
      result = await parseStatementEngine(bytes, {
        filename,
        password,
        forcedBankId: args.bank
      });
      break;
    } catch (err) {
      if (err?.code === ERROR_CODES.PASSWORD_REQUIRED || err?.code === ERROR_CODES.PASSWORD_INCORRECT) {
        if (!process.stdin.isTTY) {
          console.error(`Error [${err.code}]: ${err.message}`);
          process.exit(2);
        }
        if (err.code === ERROR_CODES.PASSWORD_INCORRECT) {
          console.error('Incorrect password. Please try again.');
        }
        password = await promptHiddenPassword('Enter statement password: ');
        if (!password) {
          console.error('Password entry cancelled.');
          process.exit(2);
        }
        continue;
      }
      console.error(`Error [${err?.code || 'PARSE_FAILED'}]: ${err?.message || err}`);
      process.exit(1);
    }
  }

  if (args.output === 'json') {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`\nBank:       ${result.bank.name} (${result.bank.code}, tier: ${result.bank.supportTier}, confidence: ${result.bank.confidence})`);
  console.log(`Account:    ${result.metadata.maskedAccountNumber || 'N/A'} (${result.bank.accountType})`);
  console.log(`Layout:     ${result.layout} | Strategy: ${result.diagnostics.extractionStrategy}`);
  console.log(`Period:     ${result.metadata.statementPeriod.startDate || '?'} -> ${result.metadata.statementPeriod.endDate || '?'}`);
  console.log(`Confidence: ${result.confidence.label}`);
  console.log(`Rows:       ${result.transactions.length} | Credits: ${formatINR(result.validation.totalCreditsPaise)} | Debits: ${formatINR(result.validation.totalDebitsPaise)}`);

  if (args.validate) {
    console.log('\nValidation:');
    console.log(`  Chronological Order: ${result.validation.chronologicalOrder}`);
    console.log(`  Balance Checks:      ${result.validation.balanceChecksPassed}/${result.validation.balanceChecksTotal} passed (${result.validation.balanceDiscrepancies} mismatches)`);
    console.log(`  Opening/Closing:     ${result.validation.openingClosingReconciled === null ? 'N/A' : result.validation.openingClosingReconciled ? 'RECONCILED' : 'MISMATCH'}`);
    if (result.confidence.warnings.length > 0) {
      console.log('  Warnings:');
      result.confidence.warnings.forEach(w => console.log(`    - ${w}`));
    }
  }

  if (args.debug) {
    console.log('\nDiagnostics (masked):');
    console.log(JSON.stringify(result.diagnostics, null, 2));
  }

  console.log('\nTransactions:');
  result.transactions.forEach((tx, idx) => {
    const sign = tx.direction === 'credit' ? '+' : '-';
    const bal = tx.balance_paise !== null ? ` | Bal: ${formatINR(tx.balance_paise)}` : '';
    console.log(`  ${String(idx + 1).padStart(2, ' ')}. ${tx.transaction_date} | ${sign}${formatINR(tx.amount_paise).padEnd(12, ' ')} | ${tx.category.padEnd(20, ' ')} | ${tx.description}${bal}`);
  });
}

main();
