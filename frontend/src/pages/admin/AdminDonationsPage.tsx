import {useEffect, useMemo, useState} from 'react';
import {AppShell} from '../../layouts/AppShell';
import {type ApiDonation, donationsApi} from '../../services/api';

/* The row shape comes from the API client, so the table and /api/donations cannot drift apart. */
type Donation = ApiDonation;

export default function AdminDonationsPage() {
    const [donations, setDonations] = useState<Donation[]>([]);
    const [search, setSearch] = useState('');
    const [purpose, setPurpose] = useState('all');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        donationsApi.list()
            .then(setDonations)
            .catch((err: unknown) => setError(
                err instanceof Error && err.message
                    ? `Failed to load donations: ${err.message}`
                    : 'Failed to load donations. Please try again.'
            ))
            .finally(() => setLoading(false));
    }, []);

    const filtered = useMemo(() => {
        return donations.filter((d) => {
            const matchesSearch = d.donor_name.toLowerCase().includes(search.toLowerCase());
            const matchesPurpose = purpose === 'all' || d.purpose === purpose;
            return matchesSearch && matchesPurpose;
        });
    }, [donations, search, purpose]);

    const total = filtered.reduce((sum, d) => sum + Number(d.amount || 0), 0);

    if (loading) return <AppShell>
        <div className="p-6">Loading donations...</div>
    </AppShell>;
    if (error) return <AppShell>
        <div className="p-6 text-red-600">{error}</div>
    </AppShell>;

    return (
        <AppShell>
            <div className="p-6 space-y-6">
                <div>
                    <h1 className="text-2xl font-bold">Donations</h1>
                    <p className="text-sm text-gray-500">All donations received through the public donation form.</p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white rounded-xl shadow p-4">
                        <p className="text-sm text-gray-500">Total (filtered)</p>
                        <p className="text-2xl font-bold">Rs. {total.toLocaleString()}</p>
                    </div>
                    <div className="bg-white rounded-xl shadow p-4">
                        <p className="text-sm text-gray-500">Donation Count</p>
                        <p className="text-2xl font-bold">{filtered.length}</p>
                    </div>
                </div>

                <div className="flex gap-3">
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search donor..."
                        className="border rounded-xl px-4 py-2 flex-1"
                    />
                    <select
                        value={purpose}
                        onChange={(e) => setPurpose(e.target.value)}
                        className="border rounded-xl px-4 py-2"
                    >
                        <option value="all">All purposes</option>
                        <option value="temple">Temple Maintenance</option>
                        <option value="event">Religious Events</option>
                        <option value="community">Community Support</option>
                    </select>
                </div>

                <div className="bg-white rounded-xl shadow overflow-hidden">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-gray-50">
                        <tr>
                            <th className="px-4 py-3">Donor</th>
                            <th className="px-4 py-3">Amount</th>
                            <th className="px-4 py-3">Purpose</th>
                            <th className="px-4 py-3">Method</th>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3">Message</th>
                        </tr>
                        </thead>
                        <tbody>
                        {filtered.map((d) => (
                            <tr key={d.id} className="border-t">
                                <td className="px-4 py-3 font-medium">{d.donor_name}</td>
                                <td className="px-4 py-3">Rs. {Number(d.amount).toLocaleString()}</td>
                                <td className="px-4 py-3 capitalize">{d.purpose}</td>
                                <td className="px-4 py-3">{d.payment_method}</td>
                                <td className="px-4 py-3">{new Date(d.created_at).toLocaleDateString()}</td>
                                <td className="px-4 py-3">{d.message || '-'}</td>
                            </tr>
                        ))}
                        {filtered.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">No donations found.</td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>
            </div>
        </AppShell>
    );
}