"use client";

import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { isElectron } from "@/lib/utils";
import { useWatchlist } from "@/contexts/watchlist-context";


// 1. Removed apiSecret from the validation schema
const formSchema = z.object({
  rootFolder: z.string().min(1, "Root folder is required."),
  apiKey: z.string().min(1, "API key is required."),
  mobileNumber: z.string().min(10, "Mobile number must be at least 10 digits."),
  pin: z.string().min(4, "PIN must be at least 4 digits."),
  toptSecret: z.string().min(1, "TOPT Secret is required."),
  autoAddSymbols: z.boolean().default(false),
});

type LoginFormValues = z.infer<typeof formSchema>;

type LoginFormProps = {
  onLoginSuccess: () => void;
};

export function LoginForm({ onLoginSuccess }: LoginFormProps) {
  const { toast } = useToast();
  const { activeBroker } = useWatchlist();
  const [isLoading, setIsLoading] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(formSchema),
    // 2. Removed apiSecret from default values
    defaultValues: {
      rootFolder: "",
      apiKey: "",
      mobileNumber: "",
      pin: "",
      toptSecret: "",
      autoAddSymbols: true,
    },
    // Set mode to 'onChange' to see validation errors as you type
    mode: "onChange",
  });

  useEffect(() => {
    const checkCredentials = async () => {
      if (isElectron()) {
        try {
          // Fetch credentials specifically for the active broker
          const savedCredentials = await window.electron.getCredentials(activeBroker);

          if (savedCredentials) {
            console.log(`[LoginForm] Loaded credentials for ${activeBroker}`);
            form.reset(savedCredentials);
          } else {
            // If no credentials found, check if it's dummy and needs defaults
            if (activeBroker === 'dummy') {
              console.log("[LoginForm] Loading Dummy defaults");
              form.reset({
                rootFolder: "C:\\Dummy\\Folder",
                apiKey: "dummy_key",
                mobileNumber: "0000000000",
                pin: "0000",
                toptSecret: "dummy_secret",
                autoAddSymbols: false
              });
            } else {
              // Reset to empty for other brokers
              form.reset({
                rootFolder: "",
                apiKey: "",
                mobileNumber: "",
                pin: "",
                toptSecret: "",
                autoAddSymbols: true,
              });
            }
          }
        } catch (e) {
          console.error("Failed to load credentials", e);
        }
      }
    };
    checkCredentials();
  }, [form, activeBroker]);


  const handleSelectFolder = async () => {
    try {
      if (isElectron()) {
        const folderPath = await window.electron.selectFolder();
        if (folderPath) {
          form.setValue("rootFolder", folderPath, { shouldValidate: true });
        }
      }
    } catch (error) {
      console.error("Failed to select folder:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Could not open folder selection dialog.",
      });
    }
  };

  async function onSubmit(data: LoginFormValues) {
    setIsLoading(true);
    setAccessToken(null);
    try {
      if (isElectron()) {
        // Send brokerId along with credentials
        const response = await window.electron.login({ credentials: data, brokerId: activeBroker });
        console.log("Response from Electron main process:", response);
        if (response && response.success) {
          await window.electron.saveCredentials(data);
          setAccessToken(response.token);
          toast({
            title: "Login Successful",
            description: "Credentials saved.",
          });
          onLoginSuccess();
        } else {
          throw new Error(response.error || "An unknown error occurred on the server.");
        }
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Login Failed",
        description: (error as Error).message,
      });
      console.error("Frontend Login Catch Block:", error);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-lg border-0 shadow-none">
      <CardHeader>
        <CardTitle>{activeBroker.charAt(0).toUpperCase() + activeBroker.slice(1)} Login</CardTitle>
        <CardDescription>Enter your API credentials to log in.</CardDescription>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <CardContent className="space-y-4">
            <FormField
              control={form.control}
              name="rootFolder"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Application Root Folder</FormLabel>
                  <div className="flex w-full items-center space-x-2">
                    <FormControl>
                      <Input
                        placeholder="Select the amibroker's root folder"
                        readOnly
                        {...field}
                      />
                    </FormControl>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSelectFolder}
                    >
                      Browse...
                    </Button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            {/* Dynamic Fields based on Broker */}
            {activeBroker === 'upstox' && (
              <>
                <FormField
                  control={form.control}
                  name="apiKey"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Upstox API key</FormLabel>
                      <FormControl>
                        <Input placeholder="Enter your API key" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="mobileNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Mobile Number</FormLabel>
                      <FormControl>
                        <Input placeholder="Enter your mobile number" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="pin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>PIN</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="Enter your PIN" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="toptSecret"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>TOPT Secret</FormLabel>
                      <FormControl>
                        <Input type="password" placeholder="Enter your TOPT Secret" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </>
            )}

            {/* Dummy Broker Fields */}
            {activeBroker === 'dummy' && (
              <div className="p-4 text-center bg-blue-50 dark:bg-blue-900/20 rounded-md border text-blue-800 dark:text-blue-200">
                <p className="text-sm">Sandbox Mode</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Click 'Login' to start with simulated data. No credentials required.
                </p>
                {/* Hidden input to satisfy validation if needed, or we rely on empty being okay for dummy if schema allows. 
                    Actually schema defaults requiring strings. Let's fill them with dummy data on submit or allow empty?
                    Easier to just disable validation or fill dummy data automatically.
                */}
              </div>
            )}

            {/* Placeholder for future brokers */}
            {activeBroker !== 'upstox' && activeBroker !== 'dummy' && (
              <div className="p-4 text-center text-muted-foreground bg-muted/20 rounded-md">
                Configuration for {activeBroker.toUpperCase()} coming soon.
              </div>
            )}
          </CardContent>
          <CardFooter className="flex flex-col items-start gap-4">
            <div className="w-full flex flex-col sm:flex-row items-center gap-2">
              {/* 3. Updated the Login Button's disabled prop */}
              <Button
                type="submit"
                disabled={isLoading || !form.formState.isValid}
                className="w-full sm:w-auto grow"
              >
                {isLoading ? "Logging in..." : "Login"}
              </Button>
              {/* 4. Added a manual validation button */}
              <Button
                type="button"
                variant="outline"
                onClick={() => form.trigger()}
              >
                Check Validation
              </Button>
            </div>
            {accessToken && (
              <div className="w-full p-3 bg-muted rounded-md">
                <p className="text-sm font-semibold text-foreground">Access Token:</p>
                <p className="text-xs text-muted-foreground break-all">{accessToken}</p>
              </div>
            )}
            {/* 5. Kept the error display */}
            {Object.keys(form.formState.errors).length > 0 && (
              <div className="w-full p-3 bg-destructive/20 rounded-md">
                <p className="text-sm font-semibold text-destructive-foreground">
                  Validation Errors:
                </p>
                <pre className="text-xs text-destructive-foreground break-all">
                  {JSON.stringify(form.formState.errors, null, 2)}
                </pre>
              </div>
            )}
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}