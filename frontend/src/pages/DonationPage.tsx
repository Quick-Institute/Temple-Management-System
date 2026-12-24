import { useState, useEffect, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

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
    if (paymentMethod === 'Bank Transfer' && !bankReference.trim()) {
      setMessage('Please enter your bank transfer reference number.');
      return;
    }
    try {
      const res = await fetch('/api/donations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          temple_id: templeId,
          donor_name: name,
          donor_phone: phone,
          amount: donationAmount,
          purpose: purpose,
          payment_method: paymentMethod,
          message: '',
          bank_reference: bankReference || null,
          transaction_ref: bankReference || null,
        }),
      });
      if (!res.ok) throw new Error('Failed');
      const saved = await res.json();
      const params = new URLSearchParams({
        amount: String(saved.amount ?? donationAmount),
        ref: String(saved.id ?? 'Not Available'),
        purpose: String(saved.purpose ?? purpose),
        date: saved.created_at
        ? new Date(saved.created_at).toLocaleDateString()
        : new Date().toLocaleDateString(),
      });
      navigate(`/donation/success?${params.toString()}`);
    } catch {
      setMessage('Failed to save donation. Is backend running?');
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
                    ? 'bg-[#0ea5e9] text-white shadow hover:bg-[#0284c7]'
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
                    ? 'bg-[#0ea5e9] text-white shadow hover:bg-[#0284c7]'
                    : 'text-gray-600 hover:bg-white'
                }`}
              >
                සිංහල
              </button>
            </div>
          </div>
        </div>

        {/* Header - CHANGED TO BLUE */}
        <div className="bg-[#0ea5e9] p-6 text-white text-center">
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
              className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9] focus:border-[#0ea5e9] outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">
              {t('donationPurpose')}
            </label>
            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9] outline-none"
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
                      ? 'bg-[#0ea5e9]  text-white border-[#0c4a6e]'
                      : 'border-gray-200 text-gray-600 hover:border-[#0ea5e9]  hover:text-[#0c4a6e]'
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
              className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9]  outline-none"
            />
          </div>
          
          <div>
  <label className="block text-sm font-bold text-gray-700 mb-1.5">Payment Method</label>
  <select
    value={paymentMethod}
    onChange={(e) => setPaymentMethod(e.target.value)}
    className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9] outline-none"
  >
    <option value="Bank Transfer">Bank Transfer</option>
    <option value="Cash">Cash</option>
  </select>
</div>

<div>
  <label className="block text-sm font-bold text-gray-700 mb-1.5">Phone Number</label>
  <input
    type="tel"
    value={phone}
    onChange={(e) => setPhone(e.target.value)}
    placeholder="07X XXX XXXX"
    className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9] outline-none"
  />
</div>

{paymentMethod === 'Bank Transfer' && (
  <>
    <div className="bg-[#f0f9ff] border border-[#bae6fd] text-[#0ea5e9] rounded-xl p-3 text-sm">
      Transfer to: <b>HNB Bank - Quick Solutions Pvt Ltd</b><br />
      Account No: <b>075010009510</b> | Branch: <b>Buttala</b><br />
      Then enter the reference from your bank slip below.
    </div>
    <div>
      <label className="block text-sm font-bold text-gray-700 mb-1.5">Bank Transfer Reference *</label>
      <input
        type="text"
        required
        value={bankReference}
        onChange={(e) => setBankReference(e.target.value)}
        placeholder="e.g. 123456789"
        className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#0ea5e9] outline-none"
      />
    </div>
  </>
)}

          {message && (
            <div
              role="status"
              className="bg-[#f0f9ff] border border-[#bae6fd] text-[#0ea5e9]  rounded-xl p-3 text-sm"
            >
              {message}
            </div>
          )}

          {/* Donate Button - CHANGED TO BLUE */}
          <button
            type="submit"
            className="w-full bg-[#0ea5e9] text-white py-3.5 rounded-xl font-black text-lg hover:bg-[#0369a1] transition shadow-lg"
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