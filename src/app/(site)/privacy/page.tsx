import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "@/components/Icons";
import { getContent } from "@/lib/content";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How this website handles visitor data.",
  alternates: { canonical: "/privacy" },
};

export default async function PrivacyPage() {
  const { profile } = await getContent();

  return (
    <div className="mx-auto w-full max-w-3xl px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted hover:text-ink">
        <ArrowLeft width={15} height={15} />
        Back to home
      </Link>

      <h1 className="mt-8 font-display text-4xl font-bold tracking-tight sm:text-5xl">Privacy</h1>
      <p className="mt-4 text-muted">
        This page explains what data this website handles and why. In short: no cookies, no advertising or tracking services,
        and no IP addresses are stored.
      </p>

      <div className="mt-12 space-y-10 leading-relaxed text-muted [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-ink [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        <section>
          <h2>Who is responsible</h2>
          <p>
            {profile.name}
            {profile.email && (
              <>
                {", "}
                <a href={`mailto:${profile.email}`} className="text-ink underline underline-offset-4">
                  {profile.email}
                </a>
              </>
            )}
            .
          </p>
        </section>

        <section>
          <h2>Visitor statistics</h2>
          <p>
            To understand how many people visit this portfolio and how they find it, the site records anonymous statistics on
            its own server. No third-party analytics service is used and no cookies are set. For each page view it stores:
          </p>
          <ul>
            <li>the page visited and the time;</li>
            <li>where the visit came from (the referring website, or a label in the link such as ?ref=cv);</li>
            <li>the approximate location (country, region and city), estimated from the IP address at the moment of the visit;</li>
            <li>the type of device, browser and operating system;</li>
            <li>clicks on the CV download and on outgoing links, and whether the contact form was sent;</li>
            <li>
              a random identifier made from the IP address, the browser and a secret that changes every day. It recognises a
              visitor for that day only and cannot be turned back into an IP address.
            </li>
          </ul>
          <p className="mt-3">
            The IP address itself is not stored. Statistics are deleted automatically after 12 months. The legal basis is a
            legitimate interest in understanding the reach of this website (Art. 6(1)(f) GDPR). If your browser sends the Global
            Privacy Control signal, no statistics are recorded for you.
          </p>
          <p className="mt-3">
            Locations are looked up offline with the{" "}
            <a href="https://db-ip.com" target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
              IP Geolocation by DB-IP
            </a>{" "}
            database (licensed under CC BY 4.0); the address is not sent to DB-IP.
          </p>
        </section>

        <section>
          <h2>Contact form</h2>
          <p>
            When you send a message, your name, email address and message are emailed to me so that I can reply. They are not
            stored on this website. The email is delivered through Google&apos;s Gmail service. Your message is kept in my mailbox
            for as long as it is needed for our conversation.
          </p>
        </section>

        <section>
          <h2>Hosting</h2>
          <p>
            The website is hosted by Hostinger. Like any web server, its infrastructure processes your IP address to deliver
            pages and may keep technical logs for security and operation.
          </p>
        </section>

        <section>
          <h2>Your rights</h2>
          <p>
            Under the GDPR you can ask for access to, correction or deletion of your personal data, restrict or object to its
            processing, and lodge a complaint with a data protection supervisory authority. Because the statistics contain no
            names, IP addresses or lasting identifiers, they usually cannot be linked back to you. For any question, write to the
            address above.
          </p>
        </section>
      </div>
    </div>
  );
}
