import Landing, { type LandingData } from "../../components/landing/Landing";

const data: LandingData = {
  eyebrow: "For customers",
  title: "Get started in a few minutes",
  lead: "Create your account, tell us when you would like a call, and follow your application any time.",
  primary: { label: "Register as customer", to: "/register/customer" },
  secondary: { label: "Sign in", to: "/login" },
  features: [
    { title: "Simple form", text: "Your name, contact details and address. Your town and district fill in from your pincode." },
    { title: "You choose the call time", text: "Say if you want a call, which days or mode suit you, and pick a date and time." },
    { title: "Your data stays private", text: "Only authorised staff can open your details, and sensitive items are stored encrypted." },
  ],
  stepsTitle: "How it works",
  steps: [
    { title: "Fill in the form", text: "It takes a few minutes. Your email is checked as you type." },
    { title: "Verify your email", text: "We send you a link. Open it once to confirm the address is yours." },
    { title: "We review your application", text: "A team member checks the details and may ask you to correct something." },
    { title: "Follow progress", text: "Sign in to see where your application stands." },
  ],
  faq: [
    { q: "Do I need documents?", a: "No. Customers only fill in the form." },
    { q: "What if I make a mistake?", a: "If something needs fixing we email you, and you correct only the marked items from your account page." },
    { q: "Can I change my details later?", a: "After approval, changes go through our team so there is always a record of what changed." },
  ],
  closing: "Ready to register?",
};

export default function CustomerLanding() { return <Landing d={data} />; }
