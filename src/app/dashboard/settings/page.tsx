"use client";

import { useState } from "react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Trash2, Plus, Save } from "lucide-react";

interface SponsorTier {
  id: string;
  name: string;
  monetaryValue: number;
  isDefault?: boolean;
}

interface TierMapping {
  id: string;
  foundName: string;
  mapsTo: string;
  monetaryValue: number;
}

const defaultTiers: SponsorTier[] = [
  { id: "1", name: "Gold", monetaryValue: 25000, isDefault: true },
  { id: "2", name: "Silver", monetaryValue: 10000, isDefault: true },
  { id: "3", name: "Bronze", monetaryValue: 5000, isDefault: true },
];

const defaultMappings: TierMapping[] = [
  { id: "1", foundName: "Bronze", mapsTo: "Bronze", monetaryValue: 5000 },
  { id: "2", foundName: "Gold", mapsTo: "Gold", monetaryValue: 25000 },
  { id: "3", foundName: "Silver", mapsTo: "Silver", monetaryValue: 10000 },
];

export default function SettingsPage() {
  const [tiers, setTiers] = useState<SponsorTier[]>(defaultTiers);
  const [mappings, setMappings] = useState<TierMapping[]>(defaultMappings);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    monetaryValue: 0,
  });

  const handleOpenDialog = () => {
    setFormData({
      name: "",
      monetaryValue: 0,
    });
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
  };

  const handleAddTier = () => {
    if (!formData.name.trim()) {
      alert("Please enter a tier name");
      return;
    }

    if (formData.monetaryValue <= 0) {
      alert("Please enter a valid monetary value");
      return;
    }

    const newTier: SponsorTier = {
      id: Date.now().toString(),
      name: formData.name,
      monetaryValue: formData.monetaryValue,
    };

    setTiers([...tiers, newTier]);
    handleCloseDialog();
  };

  const handleDeleteTier = (id: string) => {
    if (tiers.find((t) => t.id === id)?.isDefault) {
      alert("Cannot delete default tiers");
      return;
    }
    setTiers(tiers.filter((t) => t.id !== id));
  };

  const handleSaveChanges = () => {
    alert("Changes saved successfully!");
    // Here you would typically make an API call to save the changes
  };

  const handleMappingChange = (id: string, mapsTo: string) => {
    const selectedTier = tiers.find((t) => t.name === mapsTo);
    if (selectedTier) {
      setMappings(
        mappings.map((m) =>
          m.id === id
            ? { ...m, mapsTo, monetaryValue: selectedTier.monetaryValue }
            : m
        )
      );
    }
  };

  return (
    <div className="flex flex-col gap-8 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <p className="text-muted-foreground">
            Manage sponsor tiers and their monetary values shown to subscribers.
          </p>
        </div>
        <Button onClick={handleSaveChanges} className="gap-2" size="lg">
          <Save className="h-5 w-5" />
          Save Changes
        </Button>
      </div>

      {/* Sponsor Tiers Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <span className="text-2xl">🏆</span> Sponsor Tiers
            </h2>
            <p className="text-sm text-muted-foreground">
              Define the canonical tier names and their monetary value (USD) shown to subscribers.
            </p>
          </div>
          <Button
            onClick={handleOpenDialog}
            className="gap-2"
          >
            <Plus className="h-4 w-4" />
            Add Tier
          </Button>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shown Name</TableHead>
                <TableHead>Monetary Value (USD)</TableHead>
                <TableHead className="w-20">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.map((tier) => (
                <TableRow key={tier.id}>
                  <TableCell className="font-medium">{tier.name}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1">
                      $
                      {tier.monetaryValue.toLocaleString()}
                    </span>
                  </TableCell>
                  <TableCell>
                    <button
                      onClick={() => handleDeleteTier(tier.id)}
                      disabled={tier.isDefault}
                      className={
                        tier.isDefault
                          ? "text-muted-foreground cursor-not-allowed"
                          : "text-destructive hover:text-destructive/80"
                      }
                      title={
                        tier.isDefault ? "Cannot delete default tiers" : "Delete tier"
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Tier Name Mapping Section */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold">Tier Name Mapping</h2>
          <p className="text-sm text-muted-foreground">
            Sponsor tier names discovered while refreshing event data. Map each found name to a shown tier.
          </p>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Found Name (from refreshed events)</TableHead>
                <TableHead>Maps To (Shown Tier)</TableHead>
                <TableHead>Monetary Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mappings.map((mapping) => (
                <TableRow key={mapping.id}>
                  <TableCell className="font-medium">
                    {mapping.foundName}
                  </TableCell>
                  <TableCell>
                    <Select
                      value={mapping.mapsTo}
                      onValueChange={(value) =>
                        handleMappingChange(mapping.id, value)
                      }
                    >
                      <SelectTrigger className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {tiers.map((tier) => (
                          <SelectItem key={tier.id} value={tier.name}>
                            {tier.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    ${mapping.monetaryValue.toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Add Sponsor Tier Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Sponsor Tier</DialogTitle>
          </DialogHeader>

          <div className="space-y-6">
            {/* Tier Name */}
            <div className="space-y-2">
              <Label htmlFor="tier-name">Tier Name</Label>
              <Input
                id="tier-name"
                placeholder="e.g. Platinum"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
              />
            </div>

            {/* Monetary Value */}
            <div className="space-y-2">
              <Label htmlFor="monetary-value">Monetary Value (USD)</Label>
              <Input
                id="monetary-value"
                placeholder="e.g. 50000"
                type="number"
                min="0"
                value={formData.monetaryValue}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    monetaryValue: parseFloat(e.target.value),
                  })
                }
              />
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2 justify-end pt-4">
              <Button variant="outline" onClick={handleCloseDialog}>
                Cancel
              </Button>
              <Button onClick={handleAddTier}>Add Tier</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
