import test from "node:test";
import assert from "node:assert/strict";
import {loginPolicy} from "../dist/utils/loginPolicy.js";

const verified = {role: "family-user", status: "active", email_verified: true};

test("active verified accounts may log in without pending approval", () => {
    assert.deepEqual(loginPolicy(verified), {pendingApproval: false});
});

test("pending Temple Admin may log in with restricted pending state", () => {
    assert.deepEqual(loginPolicy({...verified, role: "temple-admin", status: "pending"}), {pendingApproval: true});
});

test("suspended, rejected, inactive, and deactivated accounts are denied", () => {
    for (const [status, code] of [["suspended", "ACCOUNT_SUSPENDED"], ["rejected", "ACCOUNT_REJECTED"], ["inactive", "ACCOUNT_INACTIVE"], ["deactivated", "ACCOUNT_INACTIVE"]]) {
        assert.throws(() => loginPolicy({...verified, status}), (error) => error.status === 403 && error.code === code);
    }
});

test("an unverified pending account must confirm its email first", () => {
    assert.throws(
        () => loginPolicy({...verified, role: "temple-admin", status: "pending", email_verified: false}),
        (error) => error.status === 403 && error.code === "EMAIL_NOT_VERIFIED"
    );
});
