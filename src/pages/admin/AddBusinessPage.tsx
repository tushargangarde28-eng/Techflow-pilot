import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  provisionNewBusiness,
  ProvisioningError,
  uploadBusinessLogo,
} from '@/services/superAdminService';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

const addBusinessSchema = z
  .object({
    businessName: z.string().trim().min(2, 'Business name must be at least 2 characters'),
    businessType: z.enum([
      'Restaurant',
      'Hotel Restaurant',
      'Bar / Permit Room',
      'Cafe',
      'Other',
    ]),
    phone: z.string().trim().optional(),
    email: z
      .string()
      .trim()
      .email('Enter a valid business email')
      .optional()
      .or(z.literal('')),
    addressLine: z.string().trim().min(3, 'Address is required'),
    city: z.string().trim().min(2, 'City is required'),
    district: z.string().trim().optional(),
    state: z.string().trim().min(2, 'State is required'),
    country: z.string().trim().min(2, 'Country is required'),
    pincode: z.string().trim().optional(),
    logoUrl: z.string().trim().optional(),
    ownerFullName: z.string().trim().min(2, 'Owner full name is required'),
    ownerEmail: z.string().trim().email('Enter a valid owner email'),
    ownerPhone: z.string().trim().optional(),
    ownerPassword: z.string().optional(),
    initialStatus: z.enum(['active', 'pending', 'inactive']),
    onboardingStatus: z.enum(['not_started', 'in_progress', 'completed']),
    allowExistingOwner: z.boolean(),
  })
  .refine((v) => v.allowExistingOwner || (v.ownerPassword && v.ownerPassword.length >= 8), {
    path: ['ownerPassword'],
    message: 'Owner password must be at least 8 characters',
  });

type AddBusinessFormValues = z.infer<typeof addBusinessSchema>;

export function AddBusinessPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    businessId: string;
    businessName: string;
    message: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AddBusinessFormValues>({
    resolver: zodResolver(addBusinessSchema),
    defaultValues: {
      businessName: '',
      businessType: 'Hotel Restaurant',
      phone: '',
      email: '',
      addressLine: '',
      city: '',
      district: '',
      state: 'Maharashtra',
      country: 'India',
      pincode: '',
      logoUrl: '',
      ownerFullName: '',
      ownerEmail: '',
      ownerPhone: '',
      ownerPassword: '',
      initialStatus: 'active',
      onboardingStatus: 'not_started',
      allowExistingOwner: false,
    },
  });

  const previewLogoUrl = watch('logoUrl');
  const allowExistingOwner = watch('allowExistingOwner');

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setSubmitError(null);
    try {
      const publicUrl = await uploadBusinessLogo(file, 'onboarding');
      setValue('logoUrl', publicUrl, { shouldDirty: true });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? `Logo upload failed: ${err.message}`
          : 'Unable to upload logo file. You can still paste an image URL or leave blank.'
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const onSubmit = async (values: AddBusinessFormValues) => {
    setSubmitError(null);
    setCreatedResult(null);
    try {
      const res = await provisionNewBusiness({
        businessName: values.businessName,
        businessType: values.businessType,
        phone: values.phone || undefined,
        email: values.email || undefined,
        addressLine: values.addressLine,
        city: values.city,
        district: values.district || undefined,
        state: values.state,
        country: values.country,
        pincode: values.pincode || undefined,
        logoUrl: values.logoUrl || undefined,
        ownerFullName: values.ownerFullName,
        ownerEmail: values.ownerEmail,
        ownerPhone: values.ownerPhone || undefined,
        ownerPassword: values.ownerPassword || undefined,
        initialStatus: values.initialStatus,
        onboardingStatus: values.onboardingStatus,
        allowExistingOwner: values.allowExistingOwner,
      });

      queryClient.invalidateQueries({ queryKey: ['admin-platform-summary'] });
      queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });

      setCreatedResult({
        businessId: res.business.id,
        businessName: res.business.name,
        message: res.message,
      });
    } catch (err) {
      if (err instanceof ProvisioningError && err.code === 'OWNER_EXISTS') {
        setValue('allowExistingOwner', true);
      }
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to provision new business account.'
      );
    }
  };

  if (createdResult) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <Card className="border-emerald-300 dark:border-emerald-800">
          <CardHeader>
            <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
              <CardTitle>Business Provisioned Successfully</CardTitle>
            </div>
            <CardDescription>{createdResult.message}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl bg-secondary/50 p-4 text-sm space-y-1">
              <p>
                <strong>Tenant:</strong> {createdResult.businessName}
              </p>
              <p className="text-xs text-muted-foreground">
                Default invoice prefixes, tax settings, 25 role permissions, starter categories,
                tables, and the owner login account are active immediately.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => navigate(`/admin/businesses/${createdResult.businessId}`)}>
                Open Business Details
              </Button>
              <Button variant="outline" onClick={() => navigate('/admin')}>
                Back to Businesses List
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setCreatedResult(null);
                }}
              >
                Add Another Business
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/admin')} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Add New Business</h1>
          <p className="text-sm text-muted-foreground">
            Provision an isolated tenant on Techflow Pilot and create the owner login directly.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {/* Section 1: Business Information */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Business Information</CardTitle>
            </div>
            <CardDescription>
              Each business maintains its own branding, menus, bills, staff, and isolated data.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="businessName">Business Name *</Label>
              <Input
                id="businessName"
                placeholder="e.g., Hotel Sunrise"
                {...register('businessName')}
              />
              {errors.businessName && (
                <p className="text-xs text-destructive">{errors.businessName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="businessType">Business Type *</Label>
              <Select id="businessType" {...register('businessType')}>
                <option value="Hotel Restaurant">Hotel Restaurant</option>
                <option value="Restaurant">Restaurant</option>
                <option value="Bar / Permit Room">Bar / Permit Room</option>
                <option value="Cafe">Cafe</option>
                <option value="Other">Other</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="phone">Business Phone Number</Label>
              <Input id="phone" placeholder="+91 98XXXXXXXX" {...register('phone')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email">Business Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="contact@hotelsunrise.in"
                {...register('email')}
              />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="addressLine">Address *</Label>
              <Input
                id="addressLine"
                placeholder="Plot / Main Road / Landmark"
                {...register('addressLine')}
              />
              {errors.addressLine && (
                <p className="text-xs text-destructive">{errors.addressLine.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="city">City *</Label>
              <Input id="city" placeholder="Pune / Nashik" {...register('city')} />
              {errors.city && <p className="text-xs text-destructive">{errors.city.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="district">District</Label>
              <Input id="district" placeholder="Optional" {...register('district')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="state">State *</Label>
              <Input id="state" placeholder="Maharashtra" {...register('state')} />
              {errors.state && <p className="text-xs text-destructive">{errors.state.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="country">Country *</Label>
              <Input id="country" placeholder="India" {...register('country')} />
              {errors.country && (
                <p className="text-xs text-destructive">{errors.country.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pincode">PIN / Postal Code</Label>
              <Input id="pincode" placeholder="414001" {...register('pincode')} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="logoUrl">Optional Logo (Upload or URL)</Label>
              <div className="flex gap-2">
                <Input
                  id="logoUrl"
                  placeholder="https://... (optional)"
                  {...register('logoUrl')}
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-secondary">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingLogo ? '...' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={handleLogoUpload}
                    disabled={uploadingLogo}
                  />
                </label>
              </div>
              {previewLogoUrl && (
                <img
                  src={previewLogoUrl}
                  alt="Logo preview"
                  className="mt-2 h-12 w-12 rounded-lg border object-cover"
                />
              )}
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Owner Account Creation */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Owner Account Setup</CardTitle>
            </div>
            <CardDescription>
              Create the Owner login account directly with verified access (no email server needed).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ownerFullName">Owner Full Name *</Label>
                <Input
                  id="ownerFullName"
                  placeholder="Full Name"
                  {...register('ownerFullName')}
                />
                {errors.ownerFullName && (
                  <p className="text-xs text-destructive">{errors.ownerFullName.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ownerEmail">Owner Email *</Label>
                <Input
                  id="ownerEmail"
                  type="email"
                  placeholder="owner@business.in"
                  {...register('ownerEmail')}
                />
                {errors.ownerEmail && (
                  <p className="text-xs text-destructive">{errors.ownerEmail.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ownerPhone">Owner Phone Number</Label>
                <Input id="ownerPhone" placeholder="+91 98XXXXXXXX" {...register('ownerPhone')} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ownerPassword">
                  Owner Password {allowExistingOwner ? '(Optional if linking existing)' : '*'}
                </Label>
                <div className="relative">
                  <Input
                    id="ownerPassword"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Minimum 8 characters"
                    className="pr-10"
                    {...register('ownerPassword')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.ownerPassword && (
                  <p className="text-xs text-destructive">{errors.ownerPassword.message}</p>
                )}
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border bg-secondary/40 p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-input"
                {...register('allowExistingOwner')}
              />
              <span>
                <strong>Existing Account Handling:</strong> If this email already exists in
                Techflow Pilot, assign the existing user cleanly as Owner instead of rejecting creation.
              </span>
            </label>
          </CardContent>
        </Card>

        {/* Section 3: Account Setup */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <CardTitle className="text-lg">Account Status &amp; Onboarding</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="initialStatus">Initial Account Status</Label>
              <Select id="initialStatus" {...register('initialStatus')}>
                <option value="active">Active (POS Live)</option>
                <option value="pending">Pending Setup</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboardingStatus">Onboarding Status</Label>
              <Select id="onboardingStatus" {...register('onboardingStatus')}>
                <option value="not_started">Not Started</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </Select>
            </div>
          </CardContent>
        </Card>

        {submitError && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {submitError}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => navigate('/admin')}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || uploadingLogo}>
            {isSubmitting ? 'Creating Business...' : 'Create Business & Owner Account'}
          </Button>
        </div>
      </form>
    </div>
  );
}
