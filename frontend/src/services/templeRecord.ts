/*
 * Bridges the API's record and the shape the temple pages render.
 *
 * `GET /api/temple-records/:id` returns null for every optional text field, while the pages were
 * written against `TempleRecord` from data/templeStatus, where those fields are strings. Mapping in
 * one place keeps every screen reading a record that never contains null - so no page needs its own
 * `?? ''`.
 */

import type {CapacityField, CoAdministrator, TempleAccess, TempleDocument, TempleRecord} from '../data/templeStatus'
import {normaliseTempleStatus} from '../data/templeStatus'
import {toPermissions} from '../data/coAdminPermissions'
import type {TempleApiRecord} from './templeApi'

const text = (value: string | null | undefined): string => value ?? ''

const coAdmin = (person: TempleApiRecord['coAdmins'][number]): CoAdministrator => ({
    id: person.id,
    role: person.role,
    name: person.name,
    email: person.email,
    phone: text(person.phone),
    reference: text(person.reference),
    appointedOn: text(person.appointedOn),
    status: person.status,
    permissions: toPermissions(person.permissions),
})

/** One API record as the pages expect it: every text field a string, every list present. */
export const toTempleRecord = (record: TempleApiRecord, access?: TempleAccess): TempleRecord => ({
    id: record.id,
    registrationId: record.registrationId,
    name: record.name,
    type: text(record.type),
    typeOther: text(record.typeOther),
    status: normaliseTempleStatus(record.status),
    established: text(record.established),
    chiefIncumbent: text(record.chiefIncumbent),
    description: text(record.description),
    address: text(record.address),
    village: text(record.village),
    gnDivision: text(record.gnDivision),
    dsDivision: text(record.dsDivision),
    district: text(record.district),
    province: text(record.province),
    postalCode: text(record.postalCode),
    phone: text(record.phone),
    phoneAlt: text(record.phoneAlt),
    email: text(record.email),
    website: text(record.website),
    landExtent: text(record.landExtent),
    facilities: record.facilities ?? [],
    capacity: (record.capacity ?? []).map((row): CapacityField => ({
        id: row.id,
        label: text(row.label),
        seats: text(row.seats),
    })),
    danaSessions: record.danaSessions ?? [],
    banking: {
        bank: text(record.banking?.bank),
        branch: text(record.banking?.branch),
        accountName: text(record.banking?.accountName),
        accountNumber: text(record.banking?.accountNumber),
    },
    coAdmins: (record.coAdmins ?? []).map(coAdmin),
    committee: (record.committee ?? []).map((member) => ({
        role: member.role,
        name: member.name,
        phone: text(member.phone),
    })),
    documents: (record.documents ?? []).map((document): TempleDocument => ({
        name: document.name,
        kind: text(document.kind),
        updated: text(document.updated),
    })),
    submittedOn: text(record.submittedOn),
    approvedOn: record.approvedOn,
    deletionRequestedOn: record.deletionRequestedOn,
    deletionScheduledOn: record.deletionScheduledOn,
    deleteAfter: record.deleteAfter,
    reviewNote: record.reviewNote,
    ownerEmail: record.ownerEmail,
    ownerEmails: record.ownerEmails ?? [],
    /* The server's capabilities, so the screens can hide what the API would refuse. */
    access,
})