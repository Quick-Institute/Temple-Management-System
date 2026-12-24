import {test} from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_PLATFORM_SETTINGS,
    normalisePlatformSettings,
    passwordPolicyOf,
    publicPlatformSettings,
    readPlatformSettingsPatch,
} from "../dist/utils/platformSettings.js";

/*
 * The rules behind Platform Settings: what a stored document means, which numbers are accepted,
 * and what a browser is allowed to see without signing in. The page, the rate limiter and the
 * password checks all read through these functions, so they are worth pinning down.
 */

test("an empty document is the shipped defaults", () => {
    assert.deepEqual(normalisePlatformSettings(null), DEFAULT_PLATFORM_SETTINGS);
    assert.deepEqual(normalisePlatformSettings({}), DEFAULT_PLATFORM_SETTINGS);
});

test("a stored group is merged over the defaults, missing keys keep theirs", () => {
    const settings = normalisePlatformSettings({registration: {passwordMinLength: 12}});
    assert.equal(settings.registration.passwordMinLength, 12);
    assert.equal(settings.registration.requireSymbol, true);
    assert.equal(settings.limits.readRateLimitPerMinute, 240);
});

test("a value outside its range falls back instead of being clamped", () => {
    assert.equal(normalisePlatformSettings({registration: {passwordMinLength: 1}}).registration.passwordMinLength, 8);
    assert.equal(normalisePlatformSettings({limits: {readRateLimitPerMinute: 999999}}).limits.readRateLimitPerMinute, 240);
    assert.equal(normalisePlatformSettings({limits: {emailRetryAttempts: "3"}}).limits.emailRetryAttempts, 3);
});

test("nonsense in a text field keeps the default", () => {
    assert.equal(normalisePlatformSettings({notifications: {mailReplyTo: "not-an-address"}}).notifications.mailReplyTo,
        DEFAULT_PLATFORM_SETTINGS.notifications.mailReplyTo);
    assert.equal(normalisePlatformSettings({platform: {defaultLanguage: "fr"}}).platform.defaultLanguage, "en");
});

test("the password policy is the registration group in the shape the checker uses", () => {
    const policy = passwordPolicyOf(normalisePlatformSettings({
        registration: {passwordMinLength: 14, requireNumber: false},
    }));
    assert.deepEqual(policy, {minLength: 14, requireUppercase: true, requireNumber: false, requireSymbol: true});
});

test("a valid patch is accepted field by field", () => {
    const {patch, errors} = readPlatformSettingsPatch({
        registration: {passwordMinLength: 10, requireSymbol: false},
        limits: {readRateLimitPerMinute: 600},
    });
    assert.deepEqual(errors, {});
    assert.deepEqual(patch, {
        registration: {passwordMinLength: 10, requireSymbol: false},
        limits: {readRateLimitPerMinute: 600},
    });
});

test("each bad field is reported with its own dotted path", () => {
    const {errors} = readPlatformSettingsPatch({
        registration: {passwordMinLength: 4},
        limits: {emailRetryAttempts: 99},
        notifications: {mailReplyTo: "nope"},
        platform: {supportPhone: "1"},
    });
    assert.deepEqual(Object.keys(errors).sort(), [
        "limits.emailRetryAttempts",
        "notifications.mailReplyTo",
        "platform.supportPhone",
        "registration.passwordMinLength",
    ]);
});

test("an empty group is not a change", () => {
    assert.deepEqual(readPlatformSettingsPatch({registration: {}}), {patch: {}, errors: {}});
});

test("the public view carries the contacts and rules but no limits or counts", () => {
    const open = publicPlatformSettings(DEFAULT_PLATFORM_SETTINGS);
    assert.equal(open.supportEmail, "contact@inquicksolutions.com");
    assert.equal(open.passwordPolicy.minLength, 8);
    assert.equal("limits" in open, false);
    assert.equal("registration" in open, false);
});