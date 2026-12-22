//go:build js && wasm

// Command helm is Helm's own chart loader and template engine compiled to
// WebAssembly for behold's folder page. It defines one global function:
//
//	beholdHelmTemplate(files, chartDir, options) => {manifest} | {error}
//
// files maps absolute POSIX paths to text (or a Uint8Array), chartDir is the
// chart directory, options is {name?: string, namespace?: string}. The
// manifest is what `helm template <name> <chartDir>` prints for the same files.
//
// The steps are those of Helm's cmd/helm/template.go and
// pkg/action/{install,action}.go for a client-only dry run. pkg/action itself
// is not imported: it links the Kubernetes client.
package main

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"path"
	"sort"
	"strings"
	"syscall/js"
	"time"

	"helm.sh/helm/v3/pkg/chart"
	"helm.sh/helm/v3/pkg/chart/loader"
	"helm.sh/helm/v3/pkg/chartutil"
	"helm.sh/helm/v3/pkg/engine"
	"helm.sh/helm/v3/pkg/ignore"
	"helm.sh/helm/v3/pkg/releaseutil"
)

type noNetwork struct{}

func (noNetwork) RoundTrip(r *http.Request) (*http.Response, error) {
	return nil, fmt.Errorf("%s is not fetched in a page", r.URL)
}

// entry is the os.FileInfo that .helmignore rules ask about.
type entry struct {
	name string
	dir  bool
}

func (e entry) Name() string { return e.name }
func (e entry) Size() int64  { return 0 }
func (e entry) Mode() fs.FileMode {
	if e.dir {
		return fs.ModeDir
	}
	return 0
}
func (e entry) ModTime() time.Time { return time.Time{} }
func (e entry) IsDir() bool        { return e.dir }
func (e entry) Sys() any           { return nil }

func bytesOf(v js.Value) []byte {
	if v.Type() == js.TypeString {
		return []byte(v.String())
	}
	data := make([]byte, v.Get("length").Int())
	js.CopyBytesToGo(data, v)
	return data
}

// chartFiles is loader.LoadDir over the files in memory: the files under
// chartDir, in directory-walk order, less what .helmignore names.
func chartFiles(files js.Value, chartDir string) ([]*loader.BufferedFile, error) {
	prefix := strings.TrimSuffix(chartDir, "/") + "/"
	keys := js.Global().Get("Object").Call("keys", files)
	var names []string
	for i := 0; i < keys.Length(); i++ {
		if k := keys.Index(i).String(); strings.HasPrefix(k, prefix) {
			names = append(names, strings.TrimPrefix(k, prefix))
		}
	}
	if len(names) == 0 {
		return nil, fmt.Errorf("there are no files in the chart directory %s", chartDir)
	}
	// A walk visits a directory's entries by name, so compare by segment.
	sort.Slice(names, func(i, j int) bool {
		return strings.ReplaceAll(names[i], "/", "\x00") < strings.ReplaceAll(names[j], "/", "\x00")
	})

	rules := ignore.Empty()
	if v := files.Get(prefix + ignore.HelmIgnore); !v.IsUndefined() {
		r, err := ignore.Parse(bytes.NewReader(bytesOf(v)))
		if err != nil {
			return nil, err
		}
		rules = r
	}
	rules.AddDefaults()

	var out []*loader.BufferedFile
next:
	for _, name := range names {
		parts := strings.Split(name, "/")
		for i := 1; i < len(parts); i++ {
			if rules.Ignore(strings.Join(parts[:i], "/"), entry{parts[i-1], true}) {
				continue next
			}
		}
		if rules.Ignore(name, entry{parts[len(parts)-1], false}) {
			continue
		}
		v := files.Get(prefix + name)
		if path.Ext(name) == ".tgz" && v.Type() == js.TypeString {
			return nil, fmt.Errorf("%s is an archive: pass its bytes as a Uint8Array, not as text", name)
		}
		out = append(out, &loader.BufferedFile{Name: name, Data: bytes.TrimPrefix(bytesOf(v), []byte{0xEF, 0xBB, 0xBF})})
	}
	return out, nil
}

// checkDependencies is action.CheckDependencies.
func checkDependencies(c *chart.Chart) error {
	var missing []string
outer:
	for _, r := range c.Metadata.Dependencies {
		for _, d := range c.Dependencies() {
			if d.Name() == r.Name {
				continue outer
			}
		}
		missing = append(missing, r.Name)
	}
	if len(missing) > 0 {
		return fmt.Errorf("chart dependencies are not fetched in a page: %s listed in Chart.yaml but missing in charts/ (`helm dependency build` on a machine puts them there)", strings.Join(missing, ", "))
	}
	return nil
}

func template(files js.Value, chartDir, name, namespace string) (string, error) {
	bf, err := chartFiles(files, chartDir)
	if err != nil {
		return "", err
	}
	c, err := loader.LoadFiles(bf)
	if err != nil {
		return "", err
	}
	if t := c.Metadata.Type; t != "" && t != "application" {
		return "", fmt.Errorf("%s charts are not installable", t)
	}
	if err := checkDependencies(c); err != nil {
		return "", err
	}
	if err := chartutil.ValidateReleaseName(name); err != nil {
		return "", fmt.Errorf("release name %q: %w", name, err)
	}
	given := map[string]interface{}{}
	if err := chartutil.ProcessDependenciesWithMerge(c, given); err != nil {
		return "", err
	}
	caps := chartutil.DefaultCapabilities.Copy()
	values, err := chartutil.ToRenderValuesWithSchemaValidation(c, given, chartutil.ReleaseOptions{Name: name, Namespace: namespace, Revision: 1, IsInstall: true}, caps, false)
	if err != nil {
		return "", err
	}
	if kv := c.Metadata.KubeVersion; kv != "" && !chartutil.IsCompatibleRange(kv, caps.KubeVersion.String()) {
		return "", fmt.Errorf("chart requires kubeVersion: %s which is incompatible with Kubernetes %s", kv, caps.KubeVersion.String())
	}
	// The zero engine has no cluster: `lookup` is empty and DNS is off.
	var e engine.Engine
	rendered, err := e.Render(c, values)
	if err != nil {
		return "", err
	}
	for k := range rendered {
		if strings.HasSuffix(k, "NOTES.txt") {
			delete(rendered, k)
		}
	}
	hooks, manifests, err := releaseutil.SortManifests(rendered, nil, releaseutil.InstallOrder)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for _, m := range manifests {
		fmt.Fprintf(&b, "---\n# Source: %s\n%s\n", m.Name, m.Content)
	}
	out := strings.TrimSpace(b.String()) + "\n"
	for _, h := range hooks {
		out += fmt.Sprintf("---\n# Source: %s\n%s\n", h.Path, h.Manifest)
	}
	return out, nil
}

func option(args []js.Value, key, fallback string) string {
	if len(args) > 2 && args[2].Type() == js.TypeObject {
		if v := args[2].Get(key); v.Type() == js.TypeString && v.String() != "" {
			return v.String()
		}
	}
	return fallback
}

func render(_ js.Value, args []js.Value) (result any) {
	defer func() {
		if r := recover(); r != nil {
			result = map[string]any{"error": fmt.Sprintf("helm failed: %v", r)}
		}
	}()
	if len(args) < 2 || args[0].Type() != js.TypeObject || args[1].Type() != js.TypeString {
		return map[string]any{"error": errors.New("beholdHelmTemplate(files, chartDir, options): files is an object and chartDir a string").Error()}
	}
	dir := path.Clean(args[1].String())
	out, err := template(args[0], dir, option(args, "name", path.Base(dir)), option(args, "namespace", "default"))
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	return map[string]any{"manifest": out}
}

func main() {
	http.DefaultTransport = noNetwork{}
	js.Global().Set("beholdHelmTemplate", js.FuncOf(render))
	select {}
}
