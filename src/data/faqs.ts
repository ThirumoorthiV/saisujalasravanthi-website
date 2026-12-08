// Frequently asked questions, shown on the Home page.
//
// Editable in the CMS (FAQs). Until an admin imports them there (Dashboard),
// the website uses this built-in list; after that, the CMS copy is used.
import type { Faq } from "@/types";
import { CMS } from "./cms";

export const SEED_FAQS: Faq[] = [
  {
    question: "Are your services really free?",
    icon: "HandHeart",
    answer: [
      "Yes. Every service the Trust offers — healthcare, medicines, screening camps, education support and village projects — is completely free for the people we serve. The work is run by volunteers and funded by donors and CSR partners.",
    ],
    linkLabel: "About the Trust",
    linkTo: "/about-us/",
  },
  {
    question: "Where does the Trust work?",
    icon: "MapPin",
    answer: [
      "Mainly across Telangana and Andhra Pradesh, through our Sai Swasthya wellness centres, partner hospitals and outreach camps in villages. Our office is in Banjara Hills, Hyderabad.",
    ],
    linkLabel: "Find a centre near you",
    linkTo: "/about-us/our-network/",
  },
  {
    question: "Are donations eligible for tax exemption?",
    icon: "ReceiptIndianRupee",
    answer: [
      "Yes. The Trust is registered under Sections 12A and 80G of the Income Tax Act, so donations from Indian donors are eligible for tax benefits under Section 80G.",
    ],
    linkLabel: "Ways to donate",
    linkTo: "/donate/",
  },
  {
    question: "Can NRI and foreign donors contribute?",
    icon: "Globe2",
    answer: [
      "Yes. As required by the FCRA Act, 2010, foreign contributions are received only by bank transfer into our official SBI FCRA account. After transferring, email the receipt to us for acknowledgement.",
    ],
    linkLabel: "FCRA bank details",
    linkTo: "/donate/#fcra-donations",
  },
  {
    question: "How can I volunteer with the Trust?",
    icon: "HandHelping",
    answer: [
      "Fill in the volunteer form and our team will get in touch. Doctors, nurses and other healthcare professionals can also sign up as medical volunteers for our camps and centres.",
    ],
    linkLabel: "Become a volunteer",
    linkTo: "/get-involved/volunteer/",
  },
  {
    question: "How can my company partner with you for CSR?",
    icon: "Building2",
    answer: [
      "The Trust is registered for CSR activities and works with companies on healthcare, drinking water, sanitation and education projects, with transparent reporting on how funds are used. Send us a CSR enquiry and we'll share suitable projects.",
    ],
    linkLabel: "CSR partnerships",
    linkTo: "/csr-partnerships/",
  },
];

// FAQs imported into the CMS before icons existed have none: give the original questions
// their default icon. An icon chosen in the CMS always wins.
const DEFAULT_ICON = new Map(SEED_FAQS.map((f) => [f.question, f.icon]));
export const FAQS: Faq[] = (CMS.faqs ?? SEED_FAQS).map((f) => (f.icon ? f : { ...f, icon: DEFAULT_ICON.get(f.question) }));
