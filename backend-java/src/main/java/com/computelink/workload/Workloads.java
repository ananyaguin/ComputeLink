package com.computelink.workload;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

// Registry for job kinds. Only rows with executable=true have a browser runner and a Java checker.
public final class Workloads {

    public record Spec(
            String id,
            String version,
            String category,
            String categoryLabel,
            String name,
            String description,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String checkpointNote,
            boolean executable,
            boolean checkpoint,
            boolean gpu,
            int minCores,
            List<String> fields,
            String unavailableReason
    ) {
    }

    public static final String ADAPTER_MISSING = "This workload's execution adapter must be integrated before it can run.";

    private static final List<Spec> ALL = List.of(
            spec("hash_chain", "mathematical", "Mathematical", "Hash chain", true, true, false,
                    "Your browser walks a range of numbers and folds each one into a checksum.",
                    "The owner uses that checksum to confirm every step in the range was included.",
                    "A checksum over the numbers in your assigned range.",
                    "The start and end of your range, plus a seed. No file is sent to your device.",
                    "One checksum number.",
                    "This job does not send a private dataset to your device.",
                    "Progress is the share of the range already folded. A saved checkpoint can resume that range."),
            spec("sum_squares", "mathematical", "Mathematical", "Sum of squares", true, true, false,
                    "Your browser adds the square of each number in an assigned range.",
                    "The owner checks the total against a known formula.",
                    "The sum of squares for your range.",
                    "The start and end of your range. No file is sent to your device.",
                    "One total.",
                    "This job does not send a private dataset to your device.",
                    "Progress is the share of the range already added. A saved checkpoint can resume that range."),
            spec("text_review", "human", "Human-assisted", "Text correction", true, false, false,
                    "You read a passage and submit a corrected version.",
                    "The owner compares your text with the original and approves it.",
                    "A corrected copy of the assigned passage.",
                    "One passage of text. Image, video, and 3D editors are not available.",
                    "The corrected text.",
                    "The passage is stored with the session so the owner can review it.",
                    "This task does not resume a half-written draft after the lease ends. Save the draft while the task is open."),
            spec("mandelbrot", "mathematical", "Mathematical", "Mandelbrot tile", true, false, false,
                    "Your browser colors one tile of a mathematical image.",
                    "The owner assembles the tiles into one picture.",
                    "The color of each pixel in your tile.",
                    "The tile position and image settings. No photo or private file is sent.",
                    "The colored tile.",
                    "This job does not send a private dataset to your device.",
                    "An interrupted tile starts again. This workload does not resume mid-tile."),
            placeholder("render_3d", "3D rendering", "3D rendering", List.of(
                    "Scene file", "Frame range", "Resolution", "Render engine", "Samples", "CPU, RAM, GPU", "Output format")),
            placeholder("image_processing", "Image processing", "Image processing", List.of(
                    "Images", "Resize", "Filters", "Compression", "Batch size", "Output format")),
            placeholder("video_processing", "Video processing", "Video processing", List.of(
                    "Video", "Segment length", "Resolution", "Codec", "Audio", "Output format")),
            placeholder("simulation", "Scientific simulation", "Scientific simulation", List.of(
                    "Simulation type", "Parameters", "Iterations", "Precision", "Output variables")),
            placeholder("data_processing", "Data processing", "Data processing", List.of(
                    "Dataset", "Partition", "Batch size", "Transform", "Input schema", "Output schema")),
            placeholder("inference", "AI inference", "AI inference", List.of(
                    "Model name and version", "Input data", "Batch size", "Precision", "Output schema")),
            placeholder("custom", "Custom workload", "Custom workload", List.of(
                    "Adapter id", "Input schema", "Parameters", "Partition", "Output schema", "Validation"))
    );

    private static final Map<String, Spec> BY_ID = ALL.stream().collect(Collectors.toMap(Spec::id, Function.identity()));

    private Workloads() {
    }

    public static List<Spec> all() {
        return ALL;
    }

    public static Spec find(String id) {
        return id == null ? null : BY_ID.get(id);
    }

    public static Spec requireExecutable(String id) {
        Spec spec = find(id);
        if (spec != null && spec.executable()) {
            return spec;
        }
        return null;
    }

    public static String ineligible(Spec spec, Integer reportedCores, Double reportedMemoryGb, boolean reportedGpu, Map<String, Object> requirements) {
        if (spec == null) {
            return "This workload cannot run in the browser.";
        }
        int minCores = spec.minCores();
        Double minMemory = null;
        boolean gpu = spec.gpu();
        if (requirements != null) {
            Object cores = requirements.get("min_cores");
            if (cores instanceof Number number) {
                minCores = Math.max(minCores, number.intValue());
            }
            Object memory = requirements.get("min_memory_gb");
            if (memory instanceof Number number) {
                minMemory = number.doubleValue();
            }
            Object needsGpu = requirements.get("gpu");
            if (Boolean.TRUE.equals(needsGpu)) {
                gpu = true;
            }
        }
        if (gpu && !reportedGpu) {
            return "This job asks for a GPU. This browser has not reported WebGPU.";
        }
        if (reportedCores != null && reportedCores < minCores) {
            return "This job asks for at least " + minCores + " logical processors. This browser reported " + reportedCores + ".";
        }
        if (minMemory != null && reportedMemoryGb != null && reportedMemoryGb < minMemory) {
            return "This job asks for about " + minMemory + " GB of device memory. This browser reported " + reportedMemoryGb + " GB.";
        }
        return null;
    }

    private static Spec spec(
            String id,
            String category,
            String categoryLabel,
            String name,
            boolean executable,
            boolean checkpoint,
            boolean gpu,
            String description,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String checkpointNote
    ) {
        return new Spec(id, "1", category, categoryLabel, name, description, purpose, calculates, inputNote, outputNote, privacy, checkpointNote, executable, checkpoint, gpu, 1, List.of(), "");
    }

    private static Spec placeholder(String id, String label, String name, List<String> fields) {
        return new Spec(
                id,
                "0",
                id,
                label,
                name,
                "This category is listed so an owner can see what ComputeLink is meant to run later.",
                "",
                "",
                "",
                "",
                "",
                "",
                false,
                false,
                false,
                1,
                fields,
                ADAPTER_MISSING
        );
    }
}
