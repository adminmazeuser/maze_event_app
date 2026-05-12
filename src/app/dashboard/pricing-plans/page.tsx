"use client";

import { Sparkles } from "lucide-react";

export default function PricingPlansPage() {
  return (
    <div className="relative flex items-center justify-center min-h-[calc(100vh-64px)] overflow-hidden bg-gradient-to-br from-indigo-50 via-white to-pink-50">
      {/* Animated color blobs */}
      <div className="absolute top-1/4 left-1/4 w-72 h-72 bg-purple-300 rounded-full mix-blend-multiply filter blur-3xl opacity-40 animate-pulse" />
      <div
        className="absolute top-1/3 right-1/4 w-72 h-72 bg-pink-300 rounded-full mix-blend-multiply filter blur-3xl opacity-40 animate-pulse"
        style={{ animationDelay: "1s" }}
      />
      <div
        className="absolute bottom-1/4 left-1/3 w-72 h-72 bg-indigo-300 rounded-full mix-blend-multiply filter blur-3xl opacity-40 animate-pulse"
        style={{ animationDelay: "2s" }}
      />

      {/* Content */}
      <div className="relative z-10 text-center px-6">
        <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 mb-8 shadow-2xl shadow-purple-500/30 rotate-3 hover:rotate-0 transition-transform duration-500">
          <Sparkles className="w-10 h-10 text-white" />
        </div>

        <h1 className="text-6xl md:text-7xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent mb-6">
          Coming Soon
        </h1>

        <p className="text-lg md:text-xl text-muted-foreground max-w-md mx-auto mb-8">
          We&apos;re crafting something amazing. Pricing plans will be available
          soon.
        </p>

        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/60 backdrop-blur border border-purple-200 text-sm text-purple-700 shadow-sm">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
          </span>
          Stay tuned for updates
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   ORIGINAL DESIGN — preserved for future restoration.
   ─────────────────────────────────────────────────────────────────────

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Edit2, Trash2, Plus } from "lucide-react";

interface Plan {
  id: string;
  name: string;
  price: number;
  interval: "Monthly" | "Yearly";
  maxEvents: number;
  features: string[];
  isPopular: boolean;
  isDefault?: boolean;
}

const defaultPlans: Plan[] = [
  {
    id: "1",
    name: "Free",
    price: 0,
    interval: "Monthly",
    maxEvents: 0,
    features: [
      "Access to all free events",
      "Basic sponsor details",
      "Weekly refresh",
      "No credit card required",
    ],
    isPopular: false,
    isDefault: true,
  },
  {
    id: "2",
    name: "Pro",
    price: 29,
    interval: "Monthly",
    maxEvents: 5,
    features: [
      "5 event tracking",
      "Full sponsor details",
      "6-hour refresh",
      "Change alerts",
    ],
    isPopular: true,
    isDefault: true,
  },
  {
    id: "3",
    name: "Enterprise",
    price: 99,
    interval: "Monthly",
    maxEvents: -1,
    features: [
      "Unlimited events",
      "Full sponsor details",
      "Real-time refresh",
      "Change alerts",
      "API access",
      "Priority support",
    ],
    isPopular: false,
    isDefault: true,
  },
];

export default function PricingPlansPage() {
  const [plans, setPlans] = useState<Plan[]>(defaultPlans);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [formData, setFormData] = useState<Partial<Plan>>({
    name: "",
    price: 0,
    interval: "Monthly",
    maxEvents: 1,
    features: [],
    isPopular: false,
  });
  const [featureInput, setFeatureInput] = useState("");

  const handleOpenDialog = (plan?: Plan) => {
    if (plan) {
      setEditingPlan(plan);
      setFormData(plan);
    } else {
      setEditingPlan(null);
      setFormData({
        name: "",
        price: 0,
        interval: "Monthly",
        maxEvents: 1,
        features: [],
        isPopular: false,
      });
    }
    setFeatureInput("");
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
    setEditingPlan(null);
    setFeatureInput("");
  };

  const handleAddFeature = () => {
    if (featureInput.trim()) {
      setFormData((prev) => ({
        ...prev,
        features: [...(prev.features || []), featureInput],
      }));
      setFeatureInput("");
    }
  };

  const handleRemoveFeature = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      features: prev.features?.filter((_, i) => i !== index) || [],
    }));
  };

  const handleSavePlan = () => {
    if (!formData.name?.trim()) {
      alert("Please enter a plan name");
      return;
    }

    if (editingPlan) {
      setPlans(
        plans.map((p) =>
          p.id === editingPlan.id ? { ...formData, id: p.id } as Plan : p
        )
      );
    } else {
      const newPlan: Plan = {
        id: Date.now().toString(),
        name: formData.name || "",
        price: formData.price || 0,
        interval: formData.interval || "Monthly",
        maxEvents: formData.maxEvents || 1,
        features: formData.features || [],
        isPopular: formData.isPopular || false,
      };
      setPlans([...plans, newPlan]);
    }

    handleCloseDialog();
  };

  const handleDeletePlan = (id: string) => {
    if (plans.find((p) => p.id === id)?.isDefault) {
      alert("Cannot delete default plans");
      return;
    }
    setPlans(plans.filter((p) => p.id !== id));
  };

  return (
    <div className="flex flex-col gap-8 p-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Pricing Plans</h1>
          <p className="text-muted-foreground">
            Create and manage subscription plans for subscribers.
          </p>
        </div>
        <Button
          onClick={() => handleOpenDialog()}
          className="gap-2"
          size="lg"
        >
          <Plus className="h-5 w-5" />
          Add Plan
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {plans.map((plan) => (
          <Card
            key={plan.id}
            className={
              plan.isPopular ? "border-blue-500 border-2 relative" : ""
            }
          >
            {plan.isPopular && (
              <div className="absolute -top-3 left-1/2 transform -translate-x-1/2">
                <Badge className="bg-blue-500 text-white gap-1">
                  ⭐ Popular
                </Badge>
              </div>
            )}

            <CardHeader className="pb-4 text-center">
              <CardTitle className="text-2xl">{plan.name}</CardTitle>
            </CardHeader>

            <CardContent className="space-y-6">
              <div className="text-center">
                <div className="flex items-baseline justify-center gap-1">
                  <span className="text-4xl font-bold">${plan.price}</span>
                  <span className="text-sm text-muted-foreground">
                    /{plan.interval.toLowerCase()}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  {plan.maxEvents === -1
                    ? "Unlimited events"
                    : plan.maxEvents === 0
                      ? "Up to 0 event"
                      : `Up to ${plan.maxEvents} events`}
                </p>
              </div>

              <div className="space-y-2">
                {plan.features.map((feature, index) => (
                  <div key={index} className="flex items-start gap-2">
                    <span className="text-blue-500 mt-1">✓</span>
                    <span className="text-sm">{feature}</span>
                  </div>
                ))}
              </div>

              <div className="flex gap-2 pt-4 justify-center">
                <Button
                  variant="outline"
                  className="flex-1 max-w-xs"
                  onClick={() => handleOpenDialog(plan)}
                >
                  <Edit2 className="h-4 w-4 mr-2" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handleDeletePlan(plan.id)}
                  disabled={plan.isDefault}
                  className={plan.isDefault ? "text-muted-foreground cursor-not-allowed" : "text-destructive hover:text-destructive"}
                  title={plan.isDefault ? "Cannot delete default plans" : "Delete plan"}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingPlan ? "Edit Plan" : "Create Plan"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="plan-name">Plan Name</Label>
              <Input
                id="plan-name"
                placeholder="e.g., Premium"
                value={formData.name || ""}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="price">Price ($)</Label>
                <Input
                  id="price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.price || 0}
                  onChange={(e) =>
                    setFormData({ ...formData, price: parseFloat(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="interval">Interval</Label>
                <Select
                  value={formData.interval || "Monthly"}
                  onValueChange={(value) =>
                    setFormData({
                      ...formData,
                      interval: value as "Monthly" | "Yearly",
                    })
                  }
                >
                  <SelectTrigger id="interval">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Monthly">Monthly</SelectItem>
                    <SelectItem value="Yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="max-events">Max Events (-1 for unlimited)</Label>
              <Input
                id="max-events"
                type="number"
                min="-1"
                value={formData.maxEvents || 1}
                onChange={(e) =>
                  setFormData({ ...formData, maxEvents: parseInt(e.target.value) })
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="features">Features (one per line)</Label>
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Input
                    id="features"
                    placeholder="Enter feature and press Add"
                    value={featureInput}
                    onChange={(e) => setFeatureInput(e.target.value)}
                    onKeyPress={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddFeature();
                      }
                    }}
                  />
                  <Button onClick={handleAddFeature} variant="outline">
                    Add
                  </Button>
                </div>

                <div className="space-y-1 max-h-32 overflow-y-auto bg-muted p-2 rounded">
                  {(formData.features || []).map((feature, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between bg-background p-2 rounded text-sm"
                    >
                      <span>{feature}</span>
                      <button
                        onClick={() => handleRemoveFeature(index)}
                        className="text-destructive hover:text-destructive/80"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="popular"
                checked={formData.isPopular || false}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, isPopular: !!checked })
                }
              />
              <Label htmlFor="popular" className="cursor-pointer">
                Mark as popular
              </Label>
            </div>

            <div className="flex gap-2 justify-end pt-4">
              <Button variant="outline" onClick={handleCloseDialog}>
                Cancel
              </Button>
              <Button onClick={handleSavePlan}>
                {editingPlan ? "Update Plan" : "Create Plan"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

*/
