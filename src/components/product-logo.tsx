import { brandKey, knownAliases } from "@shared/brands";

const logos: Record<string, string> = {
  amazonaws: "amazonaws",
  amazonwebservices: "amazonwebservices",
  broadcom: "broadcom",
  cisco: "cisco",
  cloudflare: "cloudflare",
  datadog: "datadog",
  dell: "dell",
  elastic: "elastic",
  fortinet: "fortinet",
  googlecloud: "googlecloud",
  hitachi: "hitachi",
  hp: "hp",
  ibm: "ibm",
  junipernetworks: "junipernetworks",
  lenovo: "lenovo",
  microsoft: "microsoft",
  netapp: "netapp",
  newrelic: "newrelic",
  nutanix: "nutanix",
  oracle: "oracle",
  paloaltonetworks: "paloaltonetworks",
  redhat: "redhat",
  splunk: "splunk",
  uipath: "uipath",
  veeam: "veeam",
  vmware: "vmware",
  aws: "amazonwebservices",
  awsarr: "amazonwebservices",
  paloalto: "paloaltonetworks",
  dellisg: "dell",
  dellesg: "dell",
  dellcsg: "dell",
  hpinc: "hp",
  hpi: "hp",
  vmwarebybroadcom: "vmware",
  gcp: "googlecloud",
  microsoftazure: "microsoft",
  hitachivantara: "hitachi",
};

export function ProductLogo({ name }: { name: string }) {
  const key = brandKey(name);
  const mark = [name, ...knownAliases(name)]
    .map(brandKey)
    .find((k) => Object.hasOwn(logos, k));
  const mask = mark ? `url("/product-logos/${logos[mark]}.svg")` : undefined;
  if (key === "hpe" || key === "hewlettpackardenterprise")
    return (
      <span
        aria-hidden
        className="mr-1.5 inline-block h-2.5 w-5 border-[3px] border-[#01a982] align-middle"
      />
    );
  return mask ? (
    <span
      aria-hidden
      className="mr-1.5 inline-block size-4 shrink-0 bg-current align-[-0.15em]"
      style={{
        mask: `${mask} center / contain no-repeat`,
        WebkitMask: `${mask} center / contain no-repeat`,
      }}
    />
  ) : (
    <span
      aria-hidden
      className="mr-1.5 inline-grid size-4 shrink-0 place-items-center rounded bg-primary/10 align-middle text-[10px] font-bold text-link"
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function ProductNames({ names }: { names: readonly string[] }) {
  const products = [...new Set(names.filter(Boolean))];
  return products.length ? (
    <>
      {products.map((name) => (
        <span key={name} className="mr-2 inline-flex items-center last:mr-0">
          <ProductLogo name={name} />
          {name}
        </span>
      ))}
    </>
  ) : (
    <>Produk belum diisi</>
  );
}
