package com.guru.teeth3d.service;

import com.guru.teeth3d.config.StorageProperties;
import com.guru.teeth3d.model.ScanFile;
import com.guru.teeth3d.repository.ScanFileRepository;
import jakarta.annotation.PostConstruct;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Writes uploaded scan files to disk and tracks their metadata in the database.
 */
@Service
public class StorageService {

	/** Mesh formats the Three.js viewer knows how to load. */
	private static final Set<String> ALLOWED_EXTENSIONS = Set.of("stl", "obj", "ply", "glb", "gltf");

	private final StorageProperties properties;
	private final ScanFileRepository repository;
	private Path root;

	public StorageService(StorageProperties properties, ScanFileRepository repository) {
		this.properties = properties;
		this.repository = repository;
	}

	@PostConstruct
	void init() {
		this.root = Paths.get(properties.getLocation()).toAbsolutePath().normalize();
		try {
			Files.createDirectories(root);
		} catch (IOException e) {
			throw new StorageException("Could not create upload directory: " + root, e);
		}
	}

	public ScanFile store(MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new StorageException("Uploaded file is empty.");
		}

		String originalName = StringUtils.cleanPath(
				file.getOriginalFilename() == null ? "" : file.getOriginalFilename());
		if (originalName.isBlank() || originalName.contains("..")) {
			throw new StorageException("Invalid file name: " + originalName);
		}

		String ext = extensionOf(originalName);
		if (!ALLOWED_EXTENSIONS.contains(ext)) {
			throw new StorageException("Unsupported file type '." + ext
					+ "'. Allowed: " + ALLOWED_EXTENSIONS);
		}

		String storedName = UUID.randomUUID() + "." + ext;
		Path target = root.resolve(storedName).normalize();
		if (!target.getParent().equals(root)) {
			// Defensive: resolved path escaped the storage root.
			throw new StorageException("Cannot store file outside storage directory.");
		}

		try (var in = file.getInputStream()) {
			Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
		} catch (IOException e) {
			throw new StorageException("Failed to write file to disk.", e);
		}

		ScanFile scan = new ScanFile();
		scan.setOriginalName(originalName);
		scan.setStoredName(storedName);
		scan.setFormat(ext);
		scan.setContentType(file.getContentType() == null
				? "application/octet-stream" : file.getContentType());
		scan.setSizeBytes(file.getSize());
		scan.setUploadedAt(Instant.now());
		return repository.save(scan);
	}

	public List<ScanFile> listAll() {
		return repository.findAllByOrderByUploadedAtDesc();
	}

	public ScanFile getMetadata(Long id) {
		return repository.findById(id).orElseThrow(() -> new ScanNotFoundException(id));
	}

	public Resource loadAsResource(Long id) {
		ScanFile scan = getMetadata(id);
		Path file = root.resolve(scan.getStoredName()).normalize();
		try {
			Resource resource = new UrlResource(file.toUri());
			if (!resource.exists() || !resource.isReadable()) {
				throw new StorageException("Stored file is missing or unreadable: " + scan.getStoredName());
			}
			return resource;
		} catch (MalformedURLException e) {
			throw new StorageException("Could not read stored file: " + scan.getStoredName(), e);
		}
	}

	public void delete(Long id) {
		ScanFile scan = getMetadata(id);
		Path file = root.resolve(scan.getStoredName()).normalize();
		try {
			Files.deleteIfExists(file);
		} catch (IOException e) {
			throw new StorageException("Failed to delete file from disk.", e);
		}
		repository.delete(scan);
	}

	private static String extensionOf(String name) {
		int dot = name.lastIndexOf('.');
		return dot < 0 ? "" : name.substring(dot + 1).toLowerCase();
	}
}
