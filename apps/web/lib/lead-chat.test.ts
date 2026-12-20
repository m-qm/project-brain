import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { memoryStore, firstTime, seenKey } from "./chat-store.ts";
import {
  parseLeadJson,
  replyToLead,
  scriptLeadReply,
  missing,
  cleanLeadWebsite,
  cleanLeadEmail,
  cleanLeadName,
  type LeadChat,
} from "./lead-chat.ts";
import { whatsappChunks, signatureOk } from "./whatsapp-chat.ts";
import { inboundMessages } from "./whatsapp-onboarding.ts";

const silentNotify = async () => ({ owner: true, lead: true });

function emptyChat(overrides: Partial<LeadChat> = {}): LeadChat {
  return {
    channel: "whatsapp",
    from: "34600000000",
    locale: "en",
    messages: [],
    answers: {},
    summary: "",
    emailed: false,
    ...overrides,
  };
}

describe("lead parsing", () => {
  test("reads the JSON block even with prose around it", () => {
    const parsed = parseLeadJson('Sure.\n{"reply":"Hi!","name":"Ana","website":"","email":"","summary":"wants a brain"}');
    assert.equal(parsed?.reply, "Hi!");
    assert.equal(parsed?.answers.name, "Ana");
    assert.equal(parsed?.summary, "wants a brain");
  });

  test("rejects a reply with no JSON or no reply text", () => {
    assert.equal(parseLeadJson("no json here"), null);
    assert.equal(parseLeadJson('{"reply":"   "}'), null);
  });

  test("keeps only the first missing field", () => {
    assert.equal(missing({}), "name");
    assert.equal(missing({ name: "Ana" }), "website");
    assert.equal(missing({ name: "Ana", website: "ana.es" }), "email");
    assert.equal(missing({ name: "Ana", website: "ana.es", email: "ana@ana.es" }), null);
  });

  test("does not read a sentence as a name, a site, or an email", () => {
    assert.equal(cleanLeadName("what is this?"), "");
    assert.equal(cleanLeadName("https://ana.es"), "");
    assert.equal(cleanLeadName("Ana Ruiz"), "Ana Ruiz");
    assert.equal(cleanLeadWebsite("ana.es/precios"), "ana.es/precios");
    assert.equal(cleanLeadWebsite("https://ana.es/precios."), "https://ana.es/precios");
    assert.equal(cleanLeadEmail("write to ana@ana.es please"), "ana@ana.es");
  });
});

describe("reply without a model", () => {
  test("asks for the missing field instead of inventing a price", () => {
    const { reply } = scriptLeadReply("en", "How much does it cost?", {});
    assert.doesNotMatch(reply, /€|\$|\d+\s?(eur|usd)/i);
    assert.match(reply, /What's your name\?/);
  });

  test("greets in Spanish and asks in Spanish", () => {
    const { reply } = scriptLeadReply("es", "Hola", {});
    assert.match(reply, /^Hola!/);
    assert.match(reply, /¿Cómo te llamas\?/);
  });

  test("falls back to the script when the model returns nothing", async () => {
    const turn = await replyToLead(null, { from: "34600000000", text: "Hi", channel: "whatsapp" }, {
      complete: async () => null,
      notify: silentNotify,
    });
    assert.equal(turn.chat.channel, "whatsapp");
    assert.match(turn.reply, /What's your name\?/);
  });
});

describe("agent turn", () => {
  test("keeps what the model extracted and asks for the next field", async () => {
    const turn = await replyToLead(null, { from: "34600000000", text: "Hola, soy Ana", channel: "whatsapp" }, {
      complete: async () => '{"reply":"Hola Ana!","name":"Ana","website":"","email":"","summary":"quiere una base"}',
      notify: silentNotify,
    });
    assert.equal(turn.chat.answers.name, "Ana");
    assert.equal(turn.chat.locale, "es");
    assert.equal(turn.chat.summary, "quiere una base");
    assert.equal(turn.reply, "Hola Ana!");
  });

  test("a second round keeps the first answer", async () => {
    const first = await replyToLead(null, { from: "34600000000", text: "Hi, I'm Ana", channel: "whatsapp" }, {
      complete: async () => '{"reply":"Hi Ana! What is your website?","name":"Ana","website":"","email":""}',
      notify: silentNotify,
    });
    const second = await replyToLead(first.chat, { from: "34600000000", text: "ana.es", channel: "whatsapp" }, {
      complete: async () => '{"reply":"Thanks. What email should I use?","name":"","website":"ana.es","email":""}',
      notify: silentNotify,
    });
    assert.equal(second.chat.answers.name, "Ana");
    assert.equal(second.chat.answers.website, "ana.es");
    assert.equal(second.chat.messages.length, 4);
  });

  test("emails the lead once, not on every later message", async () => {
    let calls = 0;
    const notify = async () => {
      calls += 1;
      return { owner: true, lead: true };
    };
    let chat: LeadChat | null = null;
    const replies = [
      '{"reply":"Hi!","name":"Ana","website":"","email":""}',
      '{"reply":"Thanks.","name":"","website":"ana.es","email":""}',
      '{"reply":"Noted.","name":"","website":"","email":"ana@ana.es"}',
      '{"reply":"Anything else?","name":"","website":"","email":""}',
    ];
    for (const [index, text] of ["Hi", "ana.es", "ana@ana.es", "thanks"].entries()) {
      const turn = await replyToLead(chat, { from: "34600000000", text, channel: "whatsapp" }, {
        complete: async () => replies[index],
        notify,
      });
      chat = turn.chat;
    }
    assert.equal(calls, 1);
    assert.equal(chat?.emailed, true);
    assert.equal(chat?.leadEmailed, true);
  });

  test("stops qualifying after 24 messages from the same person", async () => {
    const chat = emptyChat({
      messages: Array.from({ length: 24 }, () => ({ role: "user" as const, text: "hi" })),
    });
    const turn = await replyToLead(chat, { from: "34600000000", text: "hi", channel: "whatsapp" }, {
      complete: async () => {
        throw new Error("the model should not be called");
      },
      notify: silentNotify,
    });
    assert.match(turn.reply, /I'll write to you here/);
  });
});

describe("whatsapp transport", () => {
  test("reads every message of a batched webhook", () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  { id: "wamid.1", from: "34600000000", type: "text", text: { body: "Hi" } },
                  { id: "wamid.2", from: "34600000000", type: "text", text: { body: "my site is ana.es" } },
                  { id: "wamid.3", from: "34600000000", type: "image" },
                ],
              },
            },
          ],
        },
      ],
    };
    assert.deepEqual(inboundMessages(body), [
      { id: "wamid.1", from: "34600000000", text: "Hi" },
      { id: "wamid.2", from: "34600000000", text: "my site is ana.es" },
    ]);
  });

  test("splits a long answer without losing text", () => {
    const long = Array.from({ length: 120 }, (_, index) => `Paragraph ${index} with some words in it.`).join("\n\n");
    const chunks = whatsappChunks(long);
    assert.ok(chunks.length > 1);
    for (const chunk of chunks) assert.ok(chunk.length <= 3500);
    const flatten = (value: string) => value.replace(/\s+/g, " ").trim();
    assert.equal(flatten(chunks.join(" ")), flatten(long));
  });

  test("rejects a webhook whose signature does not match", () => {
    const secret = "app-secret";
    const raw = '{"entry":[]}';
    assert.equal(signatureOk(raw, "sha256=deadbeef", secret), false);
    assert.equal(signatureOk(raw, null, secret), false);
    assert.equal(signatureOk(raw, "sha256=deadbeef", undefined), process.env.NODE_ENV !== "production");
  });
});

describe("retry guard", () => {
  test("answers the same message id once", async () => {
    const store = memoryStore();
    assert.equal(await firstTime(seenKey("whatsapp", "wamid.1"), store), true);
    assert.equal(await firstTime(seenKey("whatsapp", "wamid.1"), store), false);
  });
});
