import {type FormEvent, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router-dom';
import {donationsApi} from '../services/api';

const quickAmounts = [100, 500, 1000, 5000];

export default function DonationPage() {
    const {t, i18n} = useTranslation();

    const [amount, setAmount] = useState('500');
    const [name, setName] = useState('');
    const [purpose, setPurpose] = useState('temple');
    const [message, setMessage] = useState('');
    const navigate = useNavigate();

    const language = i18n.resolvedLanguage || i18n.language;

    const changeLang = (lang: 'en' | 'si') => {
        void i18n.changeLanguage(lang);
        localStorage.setItem('temple_lang', lang);
    };

    const handleDonate = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const donationAmount = Number(amount);
        if (!Number.isFinite(donationAmount) || donationAmount <= 0) {
            setMessage(t('invalidAmount'));
            return;
        }
        if (!name.trim()) {
            setMessage(t('enterName'));
            return;
        }
        try {
            /* donationsApi posts through the shared client, so the URL follows VITE_API_URL (relative /api
               by default) instead of a hard-coded localhost:5000. */
            const saved = await donationsApi.create({
                donor_name: name.trim(),
                donor_phone: '',
                amount: donationAmount,
                purpose: purpose,
                payment_method: 'Cash',
                message: '',
            });
            const params = new URLSearchParams({
                amount: String(saved.amount ?? donationAmount),
                ref: String(saved.id ?? 'Not Available'),
                purpose: String(saved.purpose ?? purpose),
                date: saved.created_at
                    ? new Date(saved.created_at).toLocaleDateString()
                    : new Date().toLocaleDateString(),
            });
            navigate(`/donation/success?${params.toString()}`);
        } catch (error) {
            /* The client throws the API's own message ("Too many requests..."), which beats a generic one. */
            setMessage(error instanceof Error && error.message
                ? `Failed to save donation: ${error.message}`
                : 'Failed to save donation. Please try again.');
        }
    };

    return (
        <div className="min-h-screen bg-[#f0f9ff] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden">

                {/* Language Selector */}
                <div className="flex justify-end px-5 pt-5">
                    <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-700">
              {t('language')}:
            </span>
                        <div className="flex gap-1 bg-gray-100 p-1 rounded-full">
                            <button
                                type="button"
                                onClick={() => changeLang('en')}
                                aria-pressed={language === 'en'}
                                className={`px-3 py-1 rounded-full text-sm transition-all ${
                                    language === 'en'
                                        ? 'bg-sage-500 text-white shadow hover:bg-sage-600'
                                        : 'text-gray-600 hover:bg-white'
                                }`}
                            >
                                English
                            </button>
                            <button
                                type="button"
                                onClick={() => changeLang('si')}
                                aria-pressed={language === 'si'}
                                className={`px-3 py-1 rounded-full text-sm transition-all ${
                                    language === 'si'
                                        ? 'bg-sage-500 text-white shadow hover:bg-sage-600'
                                        : 'text-gray-600 hover:bg-white'
                                }`}
                            >
                                සිංහල
                            </button>
                        </div>
                    </div>
                </div>

                {/* Header - CHANGED TO BLUE */}
                <div className="bg-sage-500 p-6 text-white text-center">
                    <h1 className="text-2xl font-black text-white">
                        {t('donationTitle')}
                    </h1>
                    <p className="text-sm text-white opacity-90 mt-1">
                        {t('donationDescription')}
                    </p>
                </div>

                {/* Donation Form */}
                <form onSubmit={handleDonate} className="p-6 space-y-5">
                    <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">
                            {t('donorName')}
                        </label>
                        <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={t('namePlaceholder')}
                            className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-sage-500 focus:border-sage-500 outline-none"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">
                            {t('donationPurpose')}
                        </label>
                        <select
                            value={purpose}
                            onChange={(e) => setPurpose(e.target.value)}
                            className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-sage-500 outline-none"
                        >
                            <option value="temple">{t('templeMaintenance')}</option>
                            <option value="event">{t('religiousEvents')}</option>
                            <option value="community">{t('communitySupport')}</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">
                            {t('donationAmount')}
                        </label>
                        <div className="grid grid-cols-4 gap-2 mb-3">
                            {quickAmounts.map((q) => (
                                <button
                                    key={q}
                                    type="button"
                                    onClick={() => {
                                        setAmount(q.toString());
                                        setMessage('');
                                    }}
                                    className={`py-2.5 rounded-xl border-2 font-bold transition ${
                                        amount === q.toString()
                                            ? 'bg-sage-500  text-white border-sage-900'
                                            : 'border-gray-200 text-gray-600 hover:border-sage-500  hover:text-sage-900'
                                    }`}
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                        <input
                            type="number"
                            required
                            min="1"
                            step="1"
                            value={amount}
                            onChange={(e) => {
                                setAmount(e.target.value);
                                setMessage('');
                            }}
                            placeholder="500"
                            className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-sage-500  outline-none"
                        />
                    </div>

                    {message && (
                        <div
                            role="status"
                            className="bg-[#f0f9ff] border border-[#bae6fd] text-sage-500  rounded-xl p-3 text-sm"
                        >
                            {message}
                        </div>
                    )}

                    {/* Donate Button - CHANGED TO BLUE */}
                    <button
                        type="submit"
                        className="w-full bg-sage-500 text-white py-3.5 rounded-xl font-black text-lg hover:bg-sage-700 transition shadow-lg"
                    >
                        {t('donateNow')} - Rs. {amount || '0'}
                    </button>

                    <p className="text-xs text-center text-gray-400">
                        {t('securePayment')}
                    </p>
                </form>
            </div>
        </div>
    );
}