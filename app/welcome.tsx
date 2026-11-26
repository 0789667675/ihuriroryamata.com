'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  FileDown,
  HandCoins,
  Languages,
  Menu,
  Milk,
  Smartphone,
  Tag,
  Users,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePublicLanguage } from '@/hooks/use-public-language';
import type { PublicLanguage } from '@/lib/i18n/public-copy';

type Bilingual = { en: string; rw: string };

const NAV: Array<{ href: string; label: Bilingual }> = [
  { href: '#features', label: { en: 'What you can do', rw: 'Icyo ukora' } },
  { href: '#start', label: { en: 'Get started', rw: 'Gutangira' } },
  { href: '#pricing', label: { en: 'Pricing', rw: 'Ibiciro' } },
  { href: '#faq', label: { en: 'Questions', rw: 'Ibibazo' } },
];

const FACTS: Array<{ icon: LucideIcon; text: Bilingual }> = [
  { icon: CalendarDays, text: { en: '15 days free to try', rw: 'Iminsi 15 yo kugerageza ku buntu' } },
  { icon: Smartphone, text: { en: 'Works in any phone browser', rw: 'Ikora kuri telefoni iyo ari yo yose' } },
  { icon: Languages, text: { en: 'Kinyarwanda & English', rw: 'Ikinyarwanda n’Icyongereza' } },
  { icon: Users, text: { en: 'Your records stay private to your account', rw: 'Amakuru yawe ni ayawe wenyine' } },
];

const STEPS: Array<{ title: Bilingual; body: Bilingual }> = [
  {
    title: { en: 'Create your account', rw: 'Fungura konti yawe' },
    body: { en: 'Sign up with your email and confirm it. It takes about a minute.', rw: 'Iyandikishe ukoresheje email yawe, uyemeze. Bifata nk’umunota umwe.' },
  },
  {
    title: { en: 'Add your farmers', rw: 'Andika aborozi bawe' },
    body: { en: 'Type them in, or import an Excel, CSV or PDF list. Errors are shown before anything is saved.', rw: 'Ubandike umwe ku wundi, cyangwa winjize urutonde rwa Excel, CSV cyangwa PDF. Amakosa abanza kukwereka mbere yo kubika.' },
  },
  {
    title: { en: 'Record milk every day', rw: 'Andika amata buri munsi' },
    body: { en: 'Enter morning and evening liters for each farmer. Totals add up by themselves.', rw: 'Andika litiro z’igitondo n’iz’umugoroba za buri mworozi. Igiteranyo kibarwa ubwacyo.' },
  },
  {
    title: { en: 'Close Ukwezi and pay', rw: 'Funga Ukwezi wishyure' },
    body: { en: 'Check liters, deductions and net pay per farmer, then download the PDF.', rw: 'Genzura litiro, ibyakuweho n’amafaranga yo kwishyurwa, hanyuma ukuremo PDF.' },
  },
];

const FEATURES: Array<{ icon: LucideIcon; title: Bilingual; body: Bilingual }> = [
  {
    icon: Users,
    title: { en: 'Farmer list', rw: 'Urutonde rw’aborozi' },
    body: {
      en: 'Keep each farmer’s name, code and phone number in one place. Search, edit, or import hundreds at once from Excel, CSV or PDF.',
      rw: 'Bika izina, kode na telefoni bya buri mworozi hamwe. Shakisha, hindura, cyangwa winjize amagana icyarimwe uhereye kuri Excel, CSV cyangwa PDF.',
    },
  },
  {
    icon: Milk,
    title: { en: 'Daily milk notebook (Ifishi)', rw: 'Ikaye y’amata ya buri munsi (Ifishi)' },
    body: {
      en: 'A monthly grid for morning and evening liters. Every change is logged. If your internet drops, farmer entries wait on your phone and send when you are back online.',
      rw: 'Imbonerahamwe y’ukwezi y’igitondo n’umugoroba. Buri mpinduka irabikwa. Interineti nigenda, amata y’aborozi aguma kuri telefoni akoherezwa iyo igarutse.',
    },
  },
  {
    icon: Tag,
    title: { en: 'Prices and transport', rw: 'Ibiciro n’ubwikorezi' },
    body: {
      en: 'Set your price per liter and transport rate. A new price applies from the date you choose, so old records never change.',
      rw: 'Shyiraho igiciro kuri litiro n’icy’ubwikorezi. Igiciro gishya gitangira ku itariki uhisemo, bityo inyandiko za kera ntizihinduka.',
    },
  },
  {
    icon: HandCoins,
    title: { en: 'Deductions and debts', rw: 'Ibyakuweho n’imyenda' },
    body: {
      en: 'Record feed, vet costs or cash advances and take them off the farmer’s payment. Anything unpaid carries over to the next period.',
      rw: 'Andika ibiryo, imiti y’amatungo cyangwa amafaranga yagujijwe, uyakure ku bwishyu bw’umworozi. Ibitarishyurwa bijyanwa mu gihe gikurikira.',
    },
  },
  {
    icon: FileDown,
    title: { en: 'Ukwezi statements and PDF', rw: 'Raporo za Ukwezi na PDF' },
    body: {
      en: 'Half-month reports (1–15 and 16–end) show liters, gross pay, transport, deductions and net pay for every farmer. Download and print.',
      rw: 'Raporo z’igice cy’ukwezi (1–15 na 16–isoza) zerekana litiro, amafaranga yose, ubwikorezi, ibyakuweho n’asigaye kuri buri mworozi. Uzikuremo ucape.',
    },
  },
  {
    icon: Bell,
    title: { en: 'Alerts that matter', rw: 'Imenyesha rifite akamaro' },
    body: {
      en: 'Get a warning when a collection was missed, several days show zero liters, or milk is far below the recent average.',
      rw: 'Bikumenyesha iyo amata atakusanyijwe, iminsi myinshi ari zeru, cyangwa amata ari hasi cyane ugereranyije n’impuzandengo ya vuba.',
    },
  },
];

const FAQ: Array<{ q: Bilingual; a: Bilingual }> = [
  {
    q: { en: 'Do I need a computer?', rw: 'Nkeneye mudasobwa?' },
    a: { en: 'No. Everything works in your phone’s browser. Open the site and add it to your home screen for one-tap access.', rw: 'Oya. Byose bikora muri browser ya telefoni yawe. Fungura urubuga uruhe umwanya ku ecran y’ibanze kugira ngo ujye ukinguza vuba.' },
  },
  {
    q: { en: 'What if I have no internet?', rw: 'Nigenda nta interineti?' },
    a: { en: 'You need internet for most actions. Farmer milk entries made offline are saved on your phone and sent automatically once you reconnect.', rw: 'Interineti irakenewe ku bikorwa byinshi. Amata y’aborozi wanditse nta interineti abikwa kuri telefoni akoherezwa ako kanya iyo igarutse.' },
  },
  {
    q: { en: 'Can I bring my existing farmer list?', rw: 'Nshobora kwinjiza urutonde mfite?' },
    a: { en: 'Yes. Import Excel (.xlsx, .xls), CSV or PDF files. Column names are detected, Rwandan phone numbers are tidied, and duplicates are flagged before saving.', rw: 'Yego. Injiza dosiye za Excel (.xlsx, .xls), CSV cyangwa PDF. Inkingi zirimenyekana, nimero za telefoni zirakosorwa, kandi ibisubiyemo birerekanwa mbere yo kubika.' },
  },
  {
    q: { en: 'Who can see my records?', rw: 'Ni nde ubona amakuru yanjye?' },
    a: { en: 'Only you. Every account sees just its own farmers, milk records and reports.', rw: 'Ni wowe wenyine. Buri konti ibona gusa aborozi bayo, amata na raporo byayo.' },
  },
  {
    q: { en: 'I forgot my password.', rw: 'Nibagiwe ijambobanga.' },
    a: { en: 'Use “Forgot password” on the sign-in page. We email you a link to choose a new one.', rw: 'Kanda kuri “Wibagiwe ijambobanga” ku rupapuro rwo kwinjira. Tuzakoherereza email ugire irindi rishya.' },
  },
  {
    q: { en: 'What about collection centers?', rw: 'Amakusanyirizo yo se?' },
    a: { en: 'New collection-center sign-ups are not open to the public yet. Existing center owners can sign in as usual.', rw: 'Kwiyandikisha ku makusanyirizo mashya ntibirafungurirwa buri wese. Abafite konti z’amakusanyirizo basanzwe bakomeza kwinjira.' },
  },
];

export default function WelcomePage({ copyrightYear }: { copyrightYear: number }) {
  const { language, setLanguage } = usePublicLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const lang: PublicLanguage = language === 'en' ? 'en' : 'rw';
  const tx = (text: Bilingual) => text[lang];

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);
  const navClass = (href: string) => (pendingHref === href ? 'is-navigating' : '');

  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-header-inner">
          <Link href="/" className="lp-brand" aria-label="IHURIRO RY'AMATA">
            <Image src="/brand-logo.png" width={34} height={34} alt="" className="lp-brand-logo" priority />
            <span className="lp-brand-name">IHURIRO RY&apos;AMATA</span>
          </Link>

          <nav className="lp-nav" aria-label="Main">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="lp-nav-link">
                {tx(item.label)}
              </a>
            ))}
          </nav>

          <div className="lp-header-actions">
            <div className="lp-lang" role="group" aria-label="Language">
              {(['rw', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  className={language === code ? 'is-active' : ''}
                  aria-pressed={language === code}
                  onClick={() => setLanguage(code)}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
            <Link
              href="/login"
              className={`lp-btn lp-btn-ghost lp-hide-sm ${navClass('/login')}`}
              onClick={() => setPendingHref('/login')}
            >
              {lang === 'en' ? 'Sign in' : 'Injira'}
            </Link>
            <Link
              href="/register"
              className={`lp-btn lp-btn-primary lp-hide-md ${navClass('/register')}`}
              onClick={() => setPendingHref('/register')}
            >
              {lang === 'en' ? 'Create account' : 'Fungura konti'}
            </Link>
            <button
              type="button"
              className="lp-menu-btn"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="lp-drawer"
            >
              {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="lp-drawer" id="lp-drawer">
            <nav aria-label="Mobile">
              {NAV.map((item) => (
                <a key={item.href} href={item.href} className="lp-drawer-link" onClick={closeMenu}>
                  {tx(item.label)}
                </a>
              ))}
            </nav>
            <div className="lp-drawer-actions">
              <Link href="/register" className="lp-btn lp-btn-primary lp-btn-block" onClick={closeMenu}>
                {lang === 'en' ? 'Create free account' : 'Fungura konti y’ubuntu'}
              </Link>
              <Link href="/login" className="lp-btn lp-btn-outline lp-btn-block" onClick={closeMenu}>
                {lang === 'en' ? 'Sign in' : 'Injira'}
              </Link>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Hero */}
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <p className="lp-kicker">{lang === 'en' ? 'For milk collectors in Rwanda' : 'Ku bacunda b’amata mu Rwanda'}</p>
              <h1 id="lp-hero-title" className="lp-hero-title">
                {lang === 'en'
                  ? 'Know exactly what every farmer is owed.'
                  : 'Menya neza amafaranga buri mworozi agomba kwishyurwa.'}
              </h1>
              <p className="lp-hero-lead">
                {lang === 'en'
                  ? 'Record daily milk, track deductions and debts, and get each farmer’s Ukwezi statement — all from your phone.'
                  : 'Andika amata ya buri munsi, ukurikirane ibyakuweho n’imyenda, ubone raporo ya Ukwezi ya buri mworozi — byose kuri telefoni yawe.'}
              </p>
              <div className="lp-hero-actions">
                <Link
                  href="/register"
                  className={`lp-btn lp-btn-primary lp-btn-lg ${navClass('/register')}`}
                  onClick={() => setPendingHref('/register')}
                >
                  <span>{lang === 'en' ? 'Create free account' : 'Fungura konti y’ubuntu'}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className={`lp-btn lp-btn-outline lp-btn-lg ${navClass('/login')}`}
                  onClick={() => setPendingHref('/login')}
                >
                  <span>{lang === 'en' ? 'Sign in' : 'Injira'}</span>
                </Link>
              </div>
              <ul className="lp-facts">
                {FACTS.map(({ icon: Icon, text }) => (
                  <li key={text.en}>
                    <Icon size={16} aria-hidden="true" />
                    <span>{tx(text)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <aside className="lp-hero-card" id="start" aria-labelledby="lp-start-title">
              <h2 id="lp-start-title" className="lp-card-title">
                {lang === 'en' ? 'Get started in 4 steps' : 'Tangira mu ntambwe 4'}
              </h2>
              <ol className="lp-steps">
                {STEPS.map((step, index) => (
                  <li key={step.title.en}>
                    <span className="lp-step-num" aria-hidden="true">{index + 1}</span>
                    <div>
                      <strong>{tx(step.title)}</strong>
                      <p>{tx(step.body)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </aside>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="lp-section" aria-labelledby="lp-features-title">
          <div className="lp-container">
            <div className="lp-section-head">
              <h2 id="lp-features-title">{lang === 'en' ? 'What you can do with it' : 'Icyo ushobora kuyikoresha'}</h2>
              <p>
                {lang === 'en'
                  ? 'Everything a milk collector does by notebook and calculator, in one place.'
                  : 'Ibyo umucunda akora mu ikaye no kuri calculatrice, byose biri hamwe.'}
              </p>
            </div>
            <div className="lp-feature-grid">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <article key={title.en} className="lp-feature">
                  <span className="lp-feature-icon"><Icon size={20} aria-hidden="true" /></span>
                  <h3>{tx(title)}</h3>
                  <p>{tx(body)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="lp-section lp-section-alt" aria-labelledby="lp-pricing-title">
          <div className="lp-container">
            <div className="lp-pricing">
              <div className="lp-pricing-copy">
                <h2 id="lp-pricing-title">
                  {lang === 'en' ? 'Try it free for 15 days' : 'Gerageza ku buntu iminsi 15'}
                </h2>
                <p>
                  {lang === 'en'
                    ? 'Use every feature with your real farmers first. Afterwards you pay a monthly fee that depends on how many liters you record each month.'
                    : 'Koresha ibikorwa byose n’aborozi bawe nyabo mbere. Nyuma wishyura amafaranga y’ukwezi ahuye n’ingano y’amata wandika buri kwezi.'}
                </p>
                <ul className="lp-checks">
                  <li><Check size={16} aria-hidden="true" />{lang === 'en' ? 'No payment needed to start' : 'Nta kwishyura mu gutangira'}</li>
                  <li><Check size={16} aria-hidden="true" />{lang === 'en' ? 'Pay by MTN MoMo' : 'Wishyura na MTN MoMo'}</li>
                  <li><Check size={16} aria-hidden="true" />{lang === 'en' ? 'Your plan and price are shown inside the app' : 'Ifatabuguzi n’igiciro byawe biboneka muri porogaramu'}</li>
                </ul>
              </div>
              <div className="lp-pricing-cta">
                <Link
                  href="/register"
                  className={`lp-btn lp-btn-primary lp-btn-lg lp-btn-block ${navClass('/register')}`}
                  onClick={() => setPendingHref('/register')}
                >
                  <span>{lang === 'en' ? 'Start free trial' : 'Tangira kugerageza'}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="lp-section" aria-labelledby="lp-faq-title">
          <div className="lp-container lp-faq-wrap">
            <div className="lp-section-head">
              <h2 id="lp-faq-title">{lang === 'en' ? 'Common questions' : 'Ibibazo bikunze kubazwa'}</h2>
            </div>
            <div className="lp-faq">
              {FAQ.map((item) => (
                <details key={item.q.en} className="lp-faq-item">
                  <summary>{tx(item.q)}</summary>
                  <p>{tx(item.a)}</p>
                </details>
              ))}
            </div>
            <p className="lp-faq-help">
              {lang === 'en' ? 'Still stuck? Email ' : 'Ukeneye ubufasha? Andikira '}
              <a href="mailto:support@ihuriroryamata.com">support@ihuriroryamata.com</a>
            </p>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <div className="lp-footer-brand">
            <div className="lp-footer-logo">
              <Image src="/brand-logo.png" width={28} height={28} alt="" className="lp-brand-logo" />
              <strong>IHURIRO RY&apos;AMATA</strong>
            </div>
            <p>
              {lang === 'en'
                ? 'Milk collection records and farmer payments, made simple for Rwandan collectors.'
                : 'Imicungire y’amata n’iyishyurwa ry’aborozi, yoroheye abacunda bo mu Rwanda.'}
            </p>
          </div>
          <div className="lp-footer-col">
            <h3>{lang === 'en' ? 'Account' : 'Konti'}</h3>
            <Link href="/register">{lang === 'en' ? 'Create account' : 'Fungura konti'}</Link>
            <Link href="/login">{lang === 'en' ? 'Sign in' : 'Injira'}</Link>
            <Link href="/forgot-password">{lang === 'en' ? 'Forgot password' : 'Wibagiwe ijambobanga'}</Link>
          </div>
          <div className="lp-footer-col">
            <h3>{lang === 'en' ? 'Contact' : 'Twandikire'}</h3>
            <a href="mailto:support@ihuriroryamata.com">support@ihuriroryamata.com</a>
            <a href="mailto:snemeyimana@gmail.com">snemeyimana@gmail.com</a>
            <span>{lang === 'en' ? 'Rwanda' : 'u Rwanda'}</span>
          </div>
        </div>
        <div className="lp-container lp-footer-legal">
          © {copyrightYear} Milk System Technologies Ltd. {lang === 'en' ? 'All rights reserved.' : 'Uburenganzira bwose burakingirijwe.'}
        </div>
      </footer>
    </div>
  );
}
