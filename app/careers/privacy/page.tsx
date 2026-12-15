import { CareersFrame } from '@/components/hiring/Careers';
import { CAREERS_ENTITIES, CAREERS_PRIVACY_DATE, CAREERS_PRIVACY_EMAIL } from '@/lib/careersPrivacy';

/* The privacy notice for job applicants, linked from the apply form's consent box (lib/careersPrivacy.ts says how
   to change it). Public, no sign-in, no data: plain text only. */

export const metadata = { title: 'Privacy notice for job applicants' };

const Mail = () => <a href={`mailto:${CAREERS_PRIVACY_EMAIL}`}>{CAREERS_PRIVACY_EMAIL}</a>;

export default function CareersPrivacyPage() {
  return (
    <CareersFrame title="Privacy notice">
      <article className="cp-notice">
        <h1>Privacy notice for job applicants</h1>
        <p className="cp-date">Last updated {CAREERS_PRIVACY_DATE}</p>
        <p>
          This notice explains what we do with the details you send when you apply for a job through our careers page, how long we keep them, and the choices you have.
        </p>

        <h2>Who we are</h2>
        <p>Your application is handled by the company that is hiring for the job:</p>
        <ul>
          {CAREERS_ENTITIES.map((e) => (
            <li key={e.name}>
              {e.where}: <b>{e.name}</b>, {e.address}
            </li>
          ))}
        </ul>
        <p>
          For any question about your details, write to <Mail />.
        </p>

        <h2>What we collect</h2>
        <p>What you give us on the form:</p>
        <ul>
          <li>your name, email address and phone number;</li>
          <li>the city you live in now;</li>
          <li>your years of experience and your notice period;</li>
          <li>a message to us, if you write one (up to 1,000 characters);</li>
          <li>your CV (PDF or Word, up to 5 MB).</li>
        </ul>
        <p>What we record when you apply:</p>
        <ul>
          <li>the job you applied for, and the job board or link you came from (for example LinkedIn);</li>
          <li>the date and time you agreed to this notice, and which version of it you saw;</li>
          <li>your IP address, to stop abuse such as automated or repeated applications.</li>
        </ul>
        <p>
          To tell people from automated programs, the form uses Cloudflare Turnstile. When you apply, Cloudflare checks technical details of your browser and device. Cloudflare explains what it
          collects in its{' '}
          <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">
            privacy policy
          </a>
          .
        </p>
        <p>Please do not put details in your CV or message that we do not need, such as your religion, health, passport or national ID number, or bank details.</p>

        <h2>Why we use it</h2>
        <ul>
          <li>To consider you for the job you applied for, and to contact you about it.</li>
          <li>If we take your application forward, to consider you for other suitable roles while we keep your details. Tell us if you do not want this.</li>
          <li>To check your CV for viruses before anyone opens it.</li>
          <li>To protect the careers page from spam and abuse.</li>
          <li>To keep a record that you agreed to this notice.</li>
        </ul>
        <p>
          We use your details because you agree to it when you apply, and to take the steps you ask for before a possible job offer. You can withdraw your agreement at any time (see Your rights).
          We do not sell your details, and we do not use them for marketing.
        </p>

        <h2>Who sees it</h2>
        <ul>
          <li>Our HR and talent acquisition team, who review applications.</li>
          <li>The recruiter and the hiring manager for the job you applied for.</li>
          <li>If we take your application forward: the people who interview you, who see your name, your CV and the interviews they take part in.</li>
        </ul>
        <p>Your application becomes part of our recruitment records only if our team decides to take it forward. Until then it waits in a separate inbox.</p>

        <h2>Services that hold or check your details</h2>
        <p>We use these service providers, under contract, to run the careers page and our HR system:</p>
        <ul>
          <li>
            <b>Neon</b>, which stores your details, in the United States (Virginia);
          </li>
          <li>
            <b>Render</b>, which runs our system, in the United States (Ohio), and <b>Vercel</b>, which serves the web pages you see;
          </li>
          <li>
            <b>Dropbox</b>, which stores your CV;
          </li>
          <li>
            <b>Cloudflare</b>, which runs the Turnstile check;
          </li>
          <li>an email delivery service, which sends our emails to you.</li>
        </ul>
        <p>The virus check on your CV runs on our own systems; your CV is not sent to an outside virus-scanning service.</p>
        <p>
          This means your details are stored and processed outside the UAE and India, mainly in the United States. Each provider is bound by contract to keep your details secure and confidential and
          to use them only to provide its service to us.
        </p>

        <h2>How we protect it</h2>
        <p>
          Your CV is checked for viruses before anyone can open it, and a CV that fails the check is never opened. Only people with access to recruitment in our system can see applications, and
          each person sees only what their role allows. Files are never shared through public links, and we keep a record of who opened or changed an application.
        </p>

        <h2>Emails we may send you</h2>
        <p>We may send you an email to confirm we received your application. It has no links and asks nothing of you. If we take your application forward, we will contact you about the next steps.</p>

        <h2>How long we keep it</h2>
        <table className="cp-table">
          <thead>
            <tr>
              <th>Your application</th>
              <th>We delete your details</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>We decided not to take it forward</td>
              <td>30 days after that decision</td>
            </tr>
            <tr>
              <td>We had not decided when the job closed</td>
              <td>6 months after the job closed</td>
            </tr>
            <tr>
              <td>Your CV failed the virus check</td>
              <td>30 days after you applied</td>
            </tr>
            <tr>
              <td>We took it forward</td>
              <td>You become a candidate: we keep your details until 12 months after the last activity on your applications, once none of them is still in progress</td>
            </tr>
            <tr>
              <td>You were hired</td>
              <td>Your details move to your employee records</td>
            </tr>
          </tbody>
        </table>
        <p>
          When we delete your details, we delete your CV and your contact details. We keep a record without your name, so that our recruitment figures stay correct. Backups and records of who
          opened or changed an application are kept only for a limited time, for security, and then deleted.
        </p>

        <h2>Your rights</h2>
        <p>You can ask us to:</p>
        <ul>
          <li>tell you what details we hold about you and send you a copy;</li>
          <li>correct details that are wrong;</li>
          <li>delete your details: we withdraw your application straight away and delete it within 30 days;</li>
          <li>stop using your details, which withdraws your agreement and your application;</li>
          <li>if you applied for a job in India, name someone to use these rights for you if you die or cannot act yourself.</li>
        </ul>
        <p>
          Write to <Mail />. We reply within 30 days. If you are not happy with our answer, you can complain to the UAE Data Office (for jobs in the UAE) or the Data Protection Board of India (for
          jobs in India).
        </p>

        <h2>Changes to this notice</h2>
        <p>
          If we change this notice, we put the new version and its date on this page. Applications made earlier are handled under the version the applicant agreed to, unless the law requires
          otherwise.
        </p>
      </article>
    </CareersFrame>
  );
}
