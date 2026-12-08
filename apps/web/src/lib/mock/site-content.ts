import type { PublicQuickLink } from "@/lib/data/public-types";
import { ERP_LOGIN } from "@/lib/design/erp-login";
import { legacyColleges, legacyDignitaries, legacyFlagships } from "@/lib/legacy/homepage-content";

export const university = {
  nameEn: "Chaudhary Charan Singh Haryana Agricultural University, Hisar",
  nameHi: "चौधरी चरण सिंह हरियाणा कृषि विश्वविद्यालय, हिसार",
  shortName: "CCSHAU",
  taglineEn: "Inspiring Agripreneurs",
  taglineHi: "कृषि उद्यमियों की प्रेरणास्थली",
  location: "CCS Haryana Agricultural University, Hisar - 125 004, INDIA",
  phone: "1-800-1803001",
  accreditationEn: "A+ Grade Accredited by NAEAB of ICAR",
  accreditationHi: "आईसीएआर के एनएईएबी द्वारा ए+ ग्रेड मान्यता",
};

export const navItems = [
  {
    labelEn: "Administration",
    labelHi: "प्रशासन",
    href: "#",
    children: ["Board of Management", "Vice-Chancellor", "Registrar", "Comptroller"],
  },
  {
    labelEn: "Academics",
    labelHi: "शिक्षा",
    href: "#",
    children: [
      "Colleges",
      "Admissions",
      "Admissions for International Students",
      "PG Studies",
      "UG Studies",
      "Scholarship & Fellowships",
    ],
  },
  {
    labelEn: "Directorates",
    labelHi: "निदेशालय",
    href: "#",
    children: [
      "Directorate of Research",
      "Directorate of Extension Education",
      "Human Resource Management",
      "Directorate of Students Welfare",
    ],
  },
  {
    labelEn: "Awards & Honors",
    labelHi: "पुरस्कार और सम्मान",
    href: "#",
    children: ["Awards"],
  },
  {
    labelEn: "Campus Life",
    labelHi: "कैंपस जीवन",
    href: "#",
    children: ["Hostel", "Sports", "Hospital", "Campus School", "International Linkage"],
  },
  { labelEn: "Nehru Library", labelHi: "नेहरू पुस्तकालय", href: "/college/nehru-library" },
  { labelEn: "Tenders", labelHi: "निविदाएं", href: "/design/option-b/tenders" },
  { labelEn: "Contact", labelHi: "संपर्क", href: "/design/option-b/contact" },
];

export const heroSlides = [
  {
    titleEn: "CCS HAU — Inspiring Agripreneurs",
    titleHi: "सीसीएस एचएयू — कृषि उद्यमियों की प्रेरणास्थली",
    subtitleEn: "A+ Grade Accredited by NAEAB of ICAR · One of Asia's biggest agricultural universities",
    image:
      "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=1600&q=80",
  },
  {
    titleEn: "Online Admission 2026-27",
    titleHi: "ऑनलाइन प्रवेश 2026-27",
    subtitleEn: "UG, PG and international programmes across colleges at Hisar, Kaul and Bawal",
    image:
      "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1600&q=80",
  },
  {
    titleEn: "Green Revolution & White Revolution Legacy",
    titleHi: "हरित क्रांति और श्वेत क्रांति की विरासत",
    subtitleEn: "Leading agricultural research since 1970 — named after Chaudhary Charan Singh",
    image:
      "https://images.unsplash.com/photo-1464226184884-fa280b87bab0?auto=format&fit=crop&w=1600&q=80",
  },
];

export const heritageQuotes = [
  {
    authorEn: "Chaudhary Charan Singh",
    authorHi: "चौधरी चरण सिंह",
    quoteEn:
      "The prosperity of the nation passes through the fields and barns of villages.",
    quoteHi: "देश की समृद्धि का रास्ता गांवों के खेतों एवं खलिहानों से होकर गुजरता है।",
  },
  {
    authorEn: "Norman Borlaug",
    authorHi: "नॉर्मन बोरलॉग",
    quoteEn: "The first essential component of social justice is adequate food for all mankind.",
    quoteHi: "सामाजिक न्याय का पहला आवश्यक घटक सभी मानव जाति के लिए पर्याप्त भोजन है।",
  },
  {
    authorEn: "Dr. M. S. Swaminathan",
    authorHi: "डॉ. एम. एस. स्वामीनाथन",
    quoteEn: "If farm ecology and economics go wrong, nothing else will go right in agriculture.",
    quoteHi: "अगर फार्म इकोलॉजी और इकोनॉमिक्स गलत हो जाते हैं, तो कृषि में कुछ भी सही नहीं होगा।",
  },
];

export const stats = [
  { value: "1970", labelEn: "Established", labelHi: "स्थापना" },
  { value: "A+", labelEn: "NAEAB Accredited", labelHi: "एनएईएबी मान्यता" },
  { value: "9", labelEn: "Colleges", labelHi: "महाविद्यालय" },
  { value: "1997", labelEn: "ICAR Best Institute Award", labelHi: "आईसीएआर सर्वश्रेष्ठ पुरस्कार" },
];

export const latestNews = [
  {
    id: 1,
    titleEn: "Prime Minister Internship Scheme (PMIS)",
    titleHi: "प्रधानमंत्री इंटर्नशिप योजना (पीएमआईएस)",
    date: "2026-06-20",
    category: "Notice",
  },
  {
    id: 2,
    titleEn: "Online Admission 2026-27",
    titleHi: "ऑनलाइन प्रवेश 2026-27",
    date: "2026-06-18",
    category: "Admissions",
  },
  {
    id: 3,
    titleEn: "Advertisement No. 2/2026",
    titleHi: "विज्ञापन संख्या 2/2026",
    date: "2026-06-15",
    category: "Recruitment",
  },
  {
    id: 4,
    titleEn: "Invitation of Ph.D Students for Dual Degree at Western Sydney University & CCSHAU",
    titleHi: "वेस्टर्न सिडनी विश्वविद्यालय और सीसीएसएचएयू में दोहरी डिग्री हेतु पीएच.डी. आमंत्रण",
    date: "2026-06-12",
    category: "Admissions",
  },
  {
    id: 5,
    titleEn: "16th IFSDAA International Conference — Digital Technologies for Agriculture",
    titleHi: "16वां आईएफएसडीएए अंतर्राष्ट्रीय सम्मेलन",
    date: "2026-03-19",
    category: "Event",
  },
  {
    id: 6,
    titleEn: "Handbook on Basics of Cyber Hygiene for Higher Education Institutions",
    titleHi: "उच्च शिक्षा संस्थानों के लिए साइबर स्वच्छता पुस्तिका",
    date: "2026-06-01",
    category: "Notice",
  },
];

export const heritageNotifications = {
  news: [
    "Sale of Farm Commodity Ram Dhan Singh Seed Farm — 10-06-2026",
    "Refresher Course on Education Technology — Feb 18 to Mar 10, 2026",
    "Purchases through GEM/e-tendering — 03-02-2026",
    "Advisory on Heat Wave — Safety Measures",
  ],
  recruitment: [
    "Senior Research Fellow (SRF) Recruitment — 11-05-2026",
    "National Essay Writing Competition 2026 — 30-03-2026",
    "Advertisement No. 1/2026 — 20-03-2026",
    "Requirement of part-time teachers in Campus School",
  ],
  tenders: [
    "Auction Notice RDS Seed Farm — 18-06-2026",
    "Public Auction Notice College of Agriculture — 18-06-2026",
    "Tender Notice KVK Yamunanagar — 18-06-2026",
    "Tender Notice NCRS Gokalpura — 12-06-2026",
  ],
  circulars: [
    "Office Order — Academic Calendar 2026-27",
    "Circular regarding examination schedule — May 2026",
    "Administrative order on leave policy revision",
    "Circular for faculty development programme",
  ],
};

export const dignitaries = legacyDignitaries.map(
  (person) => `${person.nameEn} — ${person.roleEn}`,
);

export const colleges = legacyColleges.map(({ nameEn, nameHi, color }) => ({
  nameEn,
  nameHi,
  color,
}));

export const quickLinks: PublicQuickLink[] = [
  "Self Service Portal for Students",
  "Online Admission",
  ERP_LOGIN,
  "Online Fee Submission",
  "Student Corner",
  "e-Tendering",
  "NIRF",
  "RTI",
  "Digital Downloads Portal",
  "Campus School",
  "Farmers' Portal",
  "ARIIA",
].map((item) =>
  typeof item === "string" ? { labelEn: item, labelHi: null, href: "#" } : item,
);

export const tenders = [
  { id: 1, title: "Auction Notice — RDS Seed Farm", dept: "RDS Seed Farm", date: "2026-06-18", status: "Open" },
  { id: 2, title: "Public Auction — College of Agriculture", dept: "COA Hisar", date: "2026-06-18", status: "Open" },
  { id: 3, title: "Tender Notice — KVK Yamunanagar", dept: "KVK", date: "2026-06-18", status: "Open" },
  { id: 4, title: "Tender Notice — NCRS Gokalpura", dept: "NCRS", date: "2026-06-12", status: "Open" },
];

export const aboutHau = {
  titleEn: "About HAU",
  titleHi: "एचएयू के बारे में",
  textEn:
    "Chaudhary Charan Singh Haryana Agricultural University, popularly known as HAU, is one of Asia's biggest agricultural universities, located at Hisar in Haryana. It is named after India's seventh Prime Minister, Chaudhary Charan Singh. A leader in agricultural research, it contributed significantly to the Green Revolution and White Revolution in India in the 1960s and 70s. It won the Indian Council of Agricultural Research's Award for the Best Institute in 1997. HAU was initially a campus of Punjab Agricultural University, Ludhiana. After the formation of Haryana in 1966, it became an autonomous institution on February 2, 1970.",
  textHi:
    "लोकप्रिय रूप से एचएयू के नाम से जाना जाने वाला चौधरी चरण सिंह हरियाणा कृषि विश्वविद्यालय एशिया के सबसे बड़े कृषि विश्वविद्यालयों में से एक है, जो हरियाणा के हिसार में स्थित है। यह भारत के सातवें प्रधानमंत्री चौधरी चरण सिंह के नाम पर है। कृषि अनुसंधान में अग्रणी, इसने 1960 और 70 के दशक में भारत में हरित क्रांति और श्वेत क्रांति में महत्वपूर्ण योगदान दिया।",
};

export const flagships = legacyFlagships.map((item) => ({
  titleEn: item.titleEn,
  titleHi: item.titleHi,
  descEn: item.descEn,
  image: item.imageUrl,
}));

export const mediaItems = [
  {
    type: "photo" as const,
    titleEn: "Photo Gallery",
    titleHi: "फोटो गैलरी",
    image:
      "https://images.unsplash.com/photo-1560439514-4e9645039924?auto=format&fit=crop&w=600&q=80",
  },
  {
    type: "video" as const,
    titleEn: "Video Gallery",
    titleHi: "वीडियो गैलरी",
    image:
      "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=600&q=80",
  },
  {
    type: "photo" as const,
    titleEn: "HAU in Media",
    titleHi: "मीडिया में एचएयू",
    image:
      "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=600&q=80",
  },
  {
    type: "photo" as const,
    titleEn: "Campus Events",
    titleHi: "परिसर कार्यक्रम",
    image:
      "https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=600&q=80",
  },
];

export const partners = [
  "ICAR",
  "NAEAB",
  "Digital India",
  "NIRF",
  "NAD",
  "agMOOCs",
  "PMIS",
  "UGC e-Samadhan",
];

export const socialLinks = [
  { label: "Twitter", labelHi: "ट्विटर" },
  { label: "Facebook", labelHi: "फेसबुक" },
  { label: "YouTube", labelHi: "यूट्यूब" },
  { label: "Instagram", labelHi: "इंस्टाग्राम" },
];
