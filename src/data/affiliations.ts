/** Add verified programs here; the home and About sections render this list. */
export const affiliations = [
  {
    name: "Startup India",
    relationship: "DPIIT-recognized startup",
    logo: "/supporters/startup-india.png",
    logoAlt: "Startup India logo",
    href: "https://www.startupindia.gov.in/",
    className: "affiliation-logo-startup",
  },
  {
    name: "StartinUP",
    relationship: "Uttar Pradesh startup program participant",
    logo: "/supporters/startinup.png",
    logoAlt: "StartinUP logo",
    href: "https://startinup.up.gov.in/",
    className: "affiliation-logo-startinup",
  },
  {
    name: "Claude for Startups",
    relationship: "Startup program participant",
    logo: "/supporters/claude.png",
    logoAlt: "Claude logo",
    href: "https://claude.com/programs/startups",
    className: "affiliation-logo-claude",
  },
  {
    name: "Sarvam Startup Program",
    relationship: "Startup program participant",
    logo: "/supporters/sarvam-wordmark.svg",
    logoAlt: "Sarvam logo",
    href: "https://www.sarvam.ai/startup-program",
    className: "affiliation-logo-sarvam",
  },
] as const;
