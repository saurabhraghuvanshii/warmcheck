import type { Metadata } from "next";
import { SetupForm } from "@/components/SetupForm";
import { TryButton } from "@/components/TryButton";
import { pageWrap, wordmark } from "@/components/ui";

export const metadata: Metadata = {
  title: "Warm Check: a daily winter check-in for someone who lives alone",
};

export default function SetupPage() {
  return (
    <div className={pageWrap}>
      <a className={wordmark} href="/">
        Warm Check
      </a>

      <section className="grid grid-cols-1 items-center gap-8 pt-6 pb-10 wide:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] wide:gap-10 wide:pt-10 wide:pb-12">
        <div>
          <h1>A daily winter check-in for someone who lives alone.</h1>
          <p className="mt-[1.1rem] max-w-[34rem] text-xl">
            Each morning they press one button to say they're up and warm. If they haven't pressed it by the
            time you choose, you get an email.
          </p>
        </div>
        <TryButton />
      </section>

      <section className="grid grid-cols-1 items-start gap-10 wide:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <SetupForm />

        <div>
          <p>
            <strong className="block">One button for them.</strong> No account and no password. Their page opens from a
            link you send, and it works on any phone.
          </p>
          <p className="mt-[1.1rem]">
            <strong className="block">An email for you when it matters.</strong> A missed check-in, a request for a
            call, or a day colder than the temperature you set.
          </p>
          <p className="mt-[1.1rem]">
            <strong className="block">A note about the day.</strong> Each morning the forecast for their town becomes
            two plain sentences: what the cold means and what to do about it.
          </p>
        </div>
      </section>
    </div>
  );
}
