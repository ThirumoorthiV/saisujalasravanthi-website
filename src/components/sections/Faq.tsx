import { useRef, useState } from "react";
import { ArrowRight, ChevronDown, MessageCircleQuestion } from "lucide-react";
import { Link } from "react-router-dom";
import { ButtonLink } from "@/components/ui/Button";
import { Section, SectionHeading } from "@/components/ui/Primitives";
import { Icon } from "@/lib/icons";
import type { Faq } from "@/types";

/** FAQPage structured data, so search engines can read the questions and answers. */
export const faqSchema = (faqs: Faq[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.question,
    acceptedAnswer: { "@type": "Answer", text: f.answer.join("\n\n") },
  })),
});

/** How long an answer takes to slide open or closed (matches duration-300 below). */
const ANIMATION_MS = 300;

function AnswerLink({ label, to, focusable }: { label: string; to: string; focusable: boolean }) {
  const cls = "mt-3 inline-flex items-center gap-1.5 font-semibold text-maroon-700 hover:underline";
  const tabIndex = focusable ? undefined : -1;
  const content = (
    <>
      {label} <ArrowRight size={16} aria-hidden />
    </>
  );
  return /^https?:/.test(to) ? (
    <a href={to} target="_blank" rel="noopener noreferrer" className={cls} tabIndex={tabIndex}>
      {content}
    </a>
  ) : (
    <Link to={to} className={cls} tabIndex={tabIndex}>
      {content}
    </Link>
  );
}

/**
 * Frequently asked questions (edited in the CMS → FAQs). Only one answer is open at a
 * time, and answers slide smoothly open and closed. Closed answers stay in the page
 * (just collapsed), so search engines still read them.
 */
export function FaqSection({ faqs, tone = "cream" }: { faqs: Faq[]; tone?: "cream" | "white" | "tint" }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const toggle = (i: number) => {
    const wasOpen = openIndex;
    setOpenIndex(wasOpen === i ? null : i);
    // While a long answer ABOVE closes, the clicked question would drift up the screen.
    // Keep it pinned in place, frame by frame, until the animation ends.
    if (wasOpen === null || wasOpen >= i) return;
    const button = buttons.current[i];
    if (!button) return;
    const startTop = button.getBoundingClientRect().top;
    const end = performance.now() + ANIMATION_MS + 50;
    const pin = () => {
      const drift = button.getBoundingClientRect().top - startTop;
      if (drift) window.scrollBy({ top: drift, behavior: "instant" as ScrollBehavior });
      if (performance.now() < end) requestAnimationFrame(pin);
    };
    requestAnimationFrame(pin);
  };

  if (faqs.length === 0) return null;
  return (
    <Section tone={tone} id="faq" className="scroll-mt-20">
      {/* Phones and tablets: heading, questions, then "Still have a question?".
          Desktop: heading with that box below it on the left, questions on the right. */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12">
        <div className="lg:col-start-1 lg:row-start-1">
          <SectionHeading eyebrow="FAQ" title="Frequently asked questions" intro="Quick answers about our work, donations, volunteering and partnerships." />
        </div>

        <div className="space-y-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {faqs.map((f, i) => {
            const open = openIndex === i;
            return (
              <div
                key={`${f.question}-${i}`}
                className={`rounded-xl bg-white ring-1 transition-shadow duration-300 ${open ? "shadow-md ring-maroon-700/25" : "shadow-sm ring-ink-200/70"}`}
              >
                <h3>
                  <button
                    ref={(el) => {
                      buttons.current[i] = el;
                    }}
                    type="button"
                    id={`faq-q-${i}`}
                    aria-expanded={open}
                    aria-controls={`faq-a-${i}`}
                    onClick={() => toggle(i)}
                    className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-4 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-maroon-700 sm:gap-4 sm:px-5"
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors duration-300 motion-reduce:transition-none ${
                        open ? "bg-gold-500 text-maroon-900" : "bg-gold-100 text-maroon-700"
                      }`}
                    >
                      <Icon name={f.icon ?? "CircleHelp"} size={20} />
                    </span>
                    <span className="min-w-0 flex-1 font-heading text-[17px] font-semibold leading-snug text-maroon-900 sm:text-lg">{f.question}</span>
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] duration-300 ease-out motion-reduce:transition-none ${
                        open ? "rotate-180 bg-maroon-700 text-white" : "bg-maroon-50 text-maroon-700"
                      }`}
                    >
                      <ChevronDown size={18} aria-hidden />
                    </span>
                  </button>
                </h3>
                {/* The answer slides open by animating the row height from 0 to its natural size. */}
                <div
                  id={`faq-a-${i}`}
                  role="region"
                  aria-labelledby={`faq-q-${i}`}
                  aria-hidden={!open}
                  className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`border-t border-ink-200/70 px-4 pb-5 pt-4 sm:pl-[76px] sm:pr-5 text-[15px] leading-relaxed text-ink-900 transition-opacity duration-300 motion-reduce:transition-none sm:text-base ${
                        open ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      {f.answer.map((p, j) => (
                        <p key={j} className={j ? "mt-3" : ""}>
                          {p}
                        </p>
                      ))}
                      {f.linkLabel && f.linkTo && <AnswerLink label={f.linkLabel} to={f.linkTo} focusable={open} />}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-8 self-start rounded-xl bg-white p-5 shadow-sm ring-1 ring-ink-200/70 lg:col-start-1 lg:row-start-2 lg:mt-0">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-maroon-50 text-maroon-700">
              <MessageCircleQuestion size={20} aria-hidden />
            </span>
            <div>
              <p className="font-semibold text-ink-900">Still have a question?</p>
              <p className="mt-0.5 text-sm text-ink-600">Write to us and the right team will get back to you.</p>
            </div>
          </div>
          <ButtonLink to="/contact-us/" variant="secondary" className="mt-4 w-full sm:w-auto">
            Contact Us
          </ButtonLink>
        </div>
      </div>
    </Section>
  );
}
