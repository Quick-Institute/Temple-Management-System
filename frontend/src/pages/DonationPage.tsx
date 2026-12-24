import { useState, useEffect, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {donationsApi} from '../services/api';

const quickAmounts = [100, 500, 1000, 5000];

export default function DonationPage() {
    const {t, i18n} = useTranslation();

    const [amount, setAmount] = useState('500');
    const [name, setName] = useState('');
    const [purpose, setPurpose] = useState('temple');
    const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
    const [phone, setPhone] = useState('');
    const [bankReference, setBankReference] = useState('');
    const [templeId, setTempleId] = useState('');
    // Resolve Sri Sambodhi temple id by code - do not hardcode UUID
    useEffect(() => {
      fetch('/api/temples/SMB-VIH-0042')
      .then((r) => r.json())
      .then((d) => {
        const t = d?. temple || d;
        if (t?.id) setTempleId(t.id);
        else if (Array.isArray(d?.temples)) {
          const found = d.temples.find((x: any) => x.code === 'SMB-VIH-0042');
          if (found?.id) setTempleId(found.id);
        }
      })
      .catch(() => {});
    });
    const [message, setMessage] = useState('');
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    const language = i18n.resolvedLanguage || i18n.language;

    const changeLang = (lang: 'en' | 'si') => {
        void i18n.changeLanguage(lang);
        localStorage.setItem('temple_lang', lang);
    };

const handleDonate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    if (!templeId) {
      setError('Temple is still loading. Please wait a moment and try again.');
      return;
    }
    if (paymentMethod === 'Bank Transfer' && !bankReference.trim()) {
      setError('Please enter the bank reference / transaction ID.');
      return;
    }
    try {
      await donationsApi.create({
        temple_id: templeId,
        donor_name: name,
        donor_phone: phone,
        amount: Number(amount),
        purpose,
        payment_method: paymentMethod,
        message,
        bank_reference: bankReference.trim(),
        transaction_ref: bankReference.trim(),
      });
      setSuccess(true);
      setName('');
      setPhone('');
      setAmount('');
      setPurpose('temple');
      setPaymentMethod('Bank Transfer');
      setMessage('');
      setBankReference('');
    } catch {
      setError('Donation failed. Please try again.');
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
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">Phone Number</label>
                      <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0771234567"
                      className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-sage-500 focus:border-sage-500 outline-none"/>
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

                    <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-4 py-3 bg-white focus:ring-2 focus:ring-sage-500 focus:border-sage-500 outline-none"
            >
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
            </select>
          </div>

          {paymentMethod === 'Bank Transfer' && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-900 space-y-1">
              <p className="font-bold">Bank Transfer Details</p>
              <p>Bank: HNB</p>
              <p>Account Name: Sri Mahabodhi Vihara</p>
              <p>Account Number: 0123456789</p>
              <p>Branch: Colombo</p>
            </div>
          )}

          {paymentMethod === 'Bank Transfer' && (
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Bank Reference / Transaction ID *</label>
              <input
                type="text"
                required
                value={bankReference}
                onChange={(e) => setBankReference(e.target.value)}
                placeholder="Enter bank reference"
                className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-sage-500 focus:border-sage-500 outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Message (Optional)</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-sage-500 focus:border-sage-500 outline-none"
            />
          </div>

          {success && (
            <div className="bg-green-50 border border-green-200 text-green-800 rounded-xl px-4 py-3 text-sm font-medium">
              Thank you for your donation! It is pending temple approval.
            </div>
          )}
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm font-medium">
              {error}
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