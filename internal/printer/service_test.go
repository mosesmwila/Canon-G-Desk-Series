package printer

import "testing"

func TestParseLpstatPDV(t *testing.T) {
	sample := `printer G2010IPP is idle.  enabled since Tue Dec 22 12:36:06 2026
printer OfficeLaser disabled since Mon Dec 21 09:00:00 2026 -
system default destination: G2010IPP
device for G2010IPP: ipp://127.0.0.1:8632/ipp/print
device for OfficeLaser: dnssd://OfficeLaser._ipp._tcp.local./
`
	printers := parseLpstatPDV(sample)
	if len(printers) != 2 {
		t.Fatalf("expected 2 printers, got %d", len(printers))
	}
	if printers[0].Name != "G2010IPP" || !printers[0].IsDefault || printers[0].Status != "idle" {
		t.Fatalf("unexpected primary printer: %+v", printers[0])
	}
	if printers[0].DeviceURI != "ipp://127.0.0.1:8632/ipp/print" {
		t.Fatalf("unexpected device URI: %q", printers[0].DeviceURI)
	}
	if printers[1].Name != "OfficeLaser" || printers[1].Status != "disabled" {
		t.Fatalf("unexpected second printer: %+v", printers[1])
	}
}

func TestParseLpoptionsColorModes(t *testing.T) {
	sample := `PageSize/Media Size: A4 Env10 *Letter
ColorModel/Output Mode: *Gray RGB
cupsPrintQuality/cupsPrintQuality: Draft *Normal High
`
	modes := parseLpoptionsColorModes(sample)
	if len(modes) != 2 {
		t.Fatalf("expected 2 color modes, got %d", len(modes))
	}
	if modes[0].OptionKey != "ColorModel" || modes[0].Value != "Gray" || !modes[0].IsDefault || modes[0].Label != "Grayscale" {
		t.Fatalf("unexpected mode[0]: %+v", modes[0])
	}
	if modes[1].Value != "RGB" || modes[1].Label != "Color" {
		t.Fatalf("unexpected mode[1]: %+v", modes[1])
	}
}

func TestParseLpstatJobsAndJobID(t *testing.T) {
	jobsOut := "G2010IPP-42             mosesmwila      204800   Tue Dec 23 14:35:00 2026\n"
	jobs := parseLpstatJobs(jobsOut)
	if len(jobs) != 1 || jobs[0].ID != "G2010IPP-42" || jobs[0].Queue != "G2010IPP" || jobs[0].SizeBytes != 204800 {
		t.Fatalf("unexpected jobs: %+v", jobs)
	}

	if id := parseLpJobID("request id is G2010IPP-43 (1 file(s))"); id != "G2010IPP-43" {
		t.Fatalf("expected G2010IPP-43, got %q", id)
	}
}
