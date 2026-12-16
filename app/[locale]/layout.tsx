import { NextIntlClientProvider } from 'next-intl'
import { getMessages, setRequestLocale } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { routing } from '@/i18n/routing'
import Header from '@/components/layout/Header'
import Footer from '@/components/layout/Footer'
import WhatsAppButton from '@/components/shared/WhatsAppButton'
import SourceCapture from '@/components/shared/SourceCapture'

// Build-time'da her locale icin statik sayfa uretir (generateStaticParams olmadan
// next-intl'in headers() kullanimi yuzunden TUM site her istekte dinamik render
// ediliyordu - Vercel Fluid Active CPU kotasi bu yuzden hizla tukeniyordu).
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: { locale: string }
}) {
  const { locale } = params

  if (!routing.locales.includes(locale as 'en' | 'tr' | 'de' | 'ru' | 'zh')) {
    // Paths like /BingSiteAuth.xml land here as a fake "locale". Pin the
    // default locale first so the root layout's getLocale() doesn't fall back
    // to reading request headers, which crashed the static page with a 500
    // instead of returning a clean 404.
    setRequestLocale(routing.defaultLocale)
    notFound()
  }

  // Statik render'a izin vermek icin locale'i erken sabitler (next-intl gereksinimi)
  setRequestLocale(locale)

  const messages = await getMessages()

  return (
    <NextIntlClientProvider messages={messages}>
      <Header />
      {children}
      <Footer />
      <WhatsAppButton />
      <SourceCapture />
    </NextIntlClientProvider>
  )
}
