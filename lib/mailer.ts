/*
 * Family emails, sent with Amazon SES.
 *
 * MAIL_MODE picks where they go:
 *   ses      (default) Amazon SES
 *   console  printed to stdout, for the local dev runner
 *   memory   kept in `sentEmails`, for the tests. Like the SES sandbox, only
 *            senders added with verifySender() are accepted.
 */

import { redact } from "./log";
import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";

import { displayTemp, displayTime, type LocalTime, type StoredDay } from "./core";
import { db, tableName } from "./db";
import type { Circle } from "./types";

export interface SendResult {
  sent: boolean;
  error: string | null;
}

export interface MemoryEmail {
  to: string[];
  subject: string;
  text: string;
}

let ses: SESClient | null = null;

function sesClient(): SESClient {
  if (!ses) ses = new SESClient({});
  return ses;
}

export function resetClientCache(): void {
  ses?.destroy();
  ses = null;
}

/** MAIL_MODE=memory: every email "sent", in order. */
export const sentEmails: MemoryEmail[] = [];
const verifiedSenders = new Set<string>();

/** MAIL_MODE=memory: accept mail from this sender, as a verified SES identity would. */
export function verifySender(address: string): void {
  verifiedSenders.add(address.toLowerCase());
}

/** MAIL_MODE=memory: forget sent emails and verified senders. */
export function resetSentEmails(): void {
  sentEmails.length = 0;
  verifiedSenders.clear();
}

/** The error text, worded like boto3's ClientError so the checks below match the Python app. */
function errorText(error: unknown): string {
  const failure = error as { name?: string; message?: string; $metadata?: unknown };
  if (failure && failure.$metadata && failure.name) {
    return `An error occurred (${failure.name}) when calling the SendEmail operation: ${failure.message ?? ""}`;
  }
  return failure instanceof Error ? failure.message : String(error);
}

/** Turn an SES failure into something the family page can show. */
function explain(text: string): string {
  if (text.includes("not verified")) {
    return (
      "Amazon SES hasn't verified one of the addresses yet. While your AWS account is in " +
      "the SES sandbox, the sender and every recipient must be verified in the SES console."
    );
  }
  if (text.includes("AccessDenied")) {
    return "This app isn't allowed to send email with Amazon SES. Check the function's permissions.";
  }
  return `Amazon SES couldn't send the email: ${text}`;
}

async function rememberResult(circle: Circle, error: string | null): Promise<void> {
  const Key = { pk: `C#${circle.id}`, sk: "META" };
  if (error) {
    await db().send(
      new UpdateCommand({
        TableName: tableName(),
        Key,
        UpdateExpression: "SET lastEmailError = :e",
        ExpressionAttributeValues: { ":e": error },
      }),
    );
  } else if (circle.lastEmailError) {
    await db().send(new UpdateCommand({ TableName: tableName(), Key, UpdateExpression: "REMOVE lastEmailError" }));
  }
}

/** Python's html.escape: & < > " and '. */
function escape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function page(heading: string, paragraphs: string[], note: string | null, link: string): string {
  let body = paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:17px;line-height:1.5;color:#16263A">${escape(p)}</p>`)
    .join("");
  if (note) {
    body +=
      '<p style="margin:18px 0;padding:14px 16px;background:#FFF4D1;border-left:5px solid #FFC94D;' +
      'font-size:17px;line-height:1.5;color:#16263A">' +
      `<strong>Today's note:</strong> ${escape(note)}</p>`;
  }
  return (
    '<div style="background:#EAF1F6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:10px;padding:26px 24px">' +
    `<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#16263A">${escape(heading)}</h1>` +
    body +
    `<p style="margin:22px 0 0"><a href="${escape(link)}" style="display:inline-block;background:#16263A;` +
    'color:#ffffff;text-decoration:none;font-size:17px;font-weight:bold;padding:12px 18px;border-radius:8px">' +
    "Open the family page</a></p>" +
    '<p style="margin:22px 0 0;font-size:13px;color:#5B6B7C">Sent by Warm Check.</p>' +
    "</div></div>"
  );
}

async function deliver(sender: string, to: string[], subject: string, text: string, html: string): Promise<void> {
  const mode = process.env.MAIL_MODE || "ses";
  if (mode === "console") {
    // Dev only. The text includes the family page link, so the person running
    // the app locally can open it.
    console.log(`\n  EMAIL to ${to.join(", ")}\n  Subject: ${subject}\n\n${text.replace(/^/gm, "  ")}\n`);
    return;
  }
  if (mode === "memory") {
    const address = (/<([^>]+)>/.exec(sender)?.[1] ?? sender).toLowerCase();
    if (!verifiedSenders.has(address)) {
      throw Object.assign(new Error(`Email address not verified ${address}`), {
        name: "MessageRejected",
        $metadata: {},
      });
    }
    sentEmails.push({ to: [...to], subject, text });
    return;
  }
  await sesClient().send(
    new SendEmailCommand({
      Source: sender,
      Destination: { ToAddresses: to },
      Message: {
        Subject: { Data: subject, Charset: "UTF-8" },
        Body: {
          Text: { Data: text, Charset: "UTF-8" },
          Html: { Data: html, Charset: "UTF-8" },
        },
      },
    }),
  );
}

/** Send one email to everyone on the circle. Never throws for a sending problem. */
export async function send(
  circle: Circle,
  subject: string,
  heading: string,
  paragraphs: string[],
  note: string | null = null,
): Promise<SendResult> {
  const sender = (process.env.SENDER_EMAIL || "").trim();
  const link = `${circle.baseUrl}/f/${circle.familyToken}`;
  let error: string | null = null;
  if (!sender) {
    error = "No sender address is set. Deploy again with the SenderEmail parameter.";
  } else {
    let text = paragraphs.join("\n\n");
    if (note) text += `\n\nToday's note: ${note}`;
    text += `\n\nFamily page: ${link}`;
    try {
      await deliver(`Warm Check <${sender}>`, circle.emails, subject, text, page(heading, paragraphs, note, link));
    } catch (failure) {
      const detail = errorText(failure);
      error = explain(detail);
      console.log(`mailer: ${redact(detail)}`);
    }
  }
  await rememberResult(circle, error);
  return { sent: error === null, error };
}

function clock(circle: Circle, here: LocalTime): string {
  return displayTime(here.time, circle.units);
}

function deadline(circle: Circle): string {
  return displayTime(circle.deadline, circle.units);
}

export function missedAlert(circle: Circle, here: LocalTime, record: StoredDay): Promise<SendResult> {
  const name = circle.elderName;
  return send(
    circle,
    `${name} hasn't checked in today`,
    `${name} hasn't checked in today`,
    [
      `${name} usually checks in by ${deadline(circle)}. It's now ${clock(circle, here)} ` +
        `in ${circle.placeName} and there's been no check-in.`,
      "Give them a call. If they check in later, you'll get another email straight away.",
    ],
    record.note?.cold ? record.note.text || null : null,
  );
}

export function allClear(circle: Circle, here: LocalTime): Promise<SendResult> {
  const name = circle.elderName;
  return send(circle, `${name} has checked in`, `${name} has checked in`, [
    `${name} checked in at ${clock(circle, here)}, after the ${deadline(circle)} check-in time. All is well.`,
  ]);
}

export function coldDay(circle: Circle, record: StoredDay): Promise<SendResult> {
  const name = circle.elderName;
  const note = record.note!;
  const low = displayTemp(note.minC, circle.units);
  return send(
    circle,
    `Cold day for ${name}: low of ${low}`,
    `Cold day in ${circle.placeName}: low of ${low}`,
    [
      `Today's forecast for ${name} goes below the ${displayTemp(circle.coldBelowC, circle.units)} ` +
        "you asked to hear about. It may be a good day to phone.",
    ],
    note.text,
  );
}

export function callRequest(circle: Circle, here: LocalTime): Promise<SendResult> {
  const name = circle.elderName;
  return send(circle, `${name} would like a call`, `${name} would like a call`, [
    `${name} pressed “Please call me” at ${clock(circle, here)}. Phone them when you can.`,
  ]);
}

export function testAlert(circle: Circle): Promise<SendResult> {
  const name = circle.elderName;
  return send(circle, "Warm Check test alert", "This is a test alert", [
    `Alerts about ${name} will arrive at this address. Nothing is wrong; you asked for this test ` +
      "from the family page.",
  ]);
}
