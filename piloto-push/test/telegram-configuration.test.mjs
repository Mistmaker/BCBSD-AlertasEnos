import test from "node:test";
import assert from "node:assert/strict";
import {telegramConfiguration,telegramConfigured} from "../src/telegram-channel.js";
test("Telegram identifica ajustes ausentes sin exponer secretos ni destinos",()=>{
 const result=telegramConfiguration({});
 assert.equal(result.tokenStatus,"missing");assert.equal(result.chatStatus,"missing");assert.equal(result.enabled,false);
 const env={TELEGRAM_ENABLED:"true",TELEGRAM_BOT_TOKEN:"123:abcdefghijklmnopqrstuv",TELEGRAM_CHAT_IDS:"123,-456"};
 const good=telegramConfiguration(env);assert.equal(telegramConfigured(env),true);assert.equal(good.destinations,2);
 assert.deepEqual(good.missingOrInvalid,[]);const text=JSON.stringify(good);assert.ok(!text.includes(env.TELEGRAM_BOT_TOKEN));assert.ok(!text.includes("-456"));
});
test("Telegram diagnostica formatos inválidos y valores JSON sin romper el Worker",()=>{
 const bad=telegramConfiguration({TELEGRAM_ENABLED:true,TELEGRAM_BOT_TOKEN:"incorrecto",TELEGRAM_CHAT_IDS:123});
 assert.equal(bad.enabled,false);assert.equal(bad.tokenStatus,"invalid_format");assert.equal(bad.chatStatus,"invalid_format");
});
