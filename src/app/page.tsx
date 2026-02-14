import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Target, Globe, Layers, TrendingUp } from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold text-lg">M</div>
            <span className="text-xl font-bold text-foreground">Maze Events</span>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" asChild><Link href="/auth">Sign In</Link></Button>
            <Button asChild><Link href="/auth?mode=signup">Get Started</Link></Button>
          </div>
        </div>
      </header>

      <section className="py-24 px-4">
        <div className="container mx-auto text-center max-w-3xl">
          <h1 className="text-5xl font-bold tracking-tight text-foreground mb-6">
            Your single source of truth for B2B event sponsorships
          </h1>
          <p className="text-xl text-muted-foreground mb-10">
            Maze Events helps you stay on top of who&apos;s sponsoring the industry events that matter most - so you can benchmark competitors, discover partnership opportunities, and make smarter decisions.
          </p>
          <div className="flex justify-center gap-4">
            <Button size="lg" asChild><Link href="/auth?mode=signup">Explore Sponsors</Link></Button>
            <Button size="lg" variant="outline" asChild><Link href="/auth">Sign In</Link></Button>
          </div>
        </div>
      </section>

      <section className="py-20 px-4 bg-card border-y">
        <div className="container mx-auto">
          <h2 className="text-3xl font-bold text-center mb-4 text-foreground">Why track B2B event sponsors?</h2>
          <p className="text-center text-muted-foreground mb-12 max-w-2xl mx-auto">
            B2B conferences and trade shows attract hundreds of sponsors across tiers. Knowing who sponsors what and when that changes gives you a strategic edge.
          </p>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { icon: Target, title: "Competitive Intelligence", desc: "See which competitors are investing in sponsorships and at what tier levels across key industry events." },
              { icon: Globe, title: "Partnership Discovery", desc: "Identify potential partners by understanding which companies are active in the same event ecosystem." },
              { icon: Layers, title: "Tier and Trend Insights", desc: "Track sponsor tiers - Gold, Silver, Bronze - and spot shifts in investment and commitment over time." },
              { icon: TrendingUp, title: "Always Up-to-Date", desc: "Sponsorship data is refreshed regularly so you never miss a new sponsor, a tier change, or a drop-off." },
            ].map((f) => (
              <Card key={f.title} className="text-center">
                <CardContent className="pt-6">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                    <f.icon className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="font-semibold text-foreground mb-2">{f.title}</h3>
                  <p className="text-sm text-muted-foreground">{f.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <footer className="py-8 px-4 border-t">
        <div className="container mx-auto text-center text-sm text-muted-foreground">
          (c) 2026 Maze Events. All rights reserved.
        </div>
      </footer>
    </div>
  );
}
